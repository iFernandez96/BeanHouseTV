# Sender protocol and backend audit (beamtv-sender)

Scope: `${WORKSPACE}/beamtv-sender` (server.js 767 lines, media-prepare.js, media-compatibility.js, subtitle-format.js, work-queue.js, public/) as the desktop signaling server + browser sender on port 8787, audited against the TV client (`../beamtv/js/app.js`, local version `0.5.15`; deployed WGT is `0.5.3`) and a skim of the Android sender (`../beamtv-android/src`). Lens: protocol chattiness and sender responsiveness as they affect TV smoothness (radio, CPU, seek latency, poster loading).

Line references are to the current working tree. Note the TV `app.js` is minified-ish one-statement-per-line, so a "line" there is often a whole function.

---

## 1. Protocol map: what actually moves over the wire

Transport summary: one WebSocket (`/ws`, `ws` 8.x, `maxPayload` 1 MiB, server.js:639) for signaling/state push, plus plain HTTP for everything bulky. There is no SSE and no HTTP long-poll; the TV does poll HTTP in two places (below).

### Pushed over WebSocket (server relays, no store-and-forward except source cache)

| Message | Direction | Trigger / frequency | Notes |
|---|---|---|---|
| `register` / `registered` / `peer-ready` / `peer-left` | both | connect/disconnect | rooms keyed by 6-char code (server.js:612-636, 650-664) |
| `signal` (SDP/ICE) | sender <-> tv | WebRTC negotiation bursts | targeted by `senderConnectionId`/`targetConnectionId` (server.js:669-684) |
| `http-offer`, `transfer-preflight(-result)`, `transfer-status`, `transfer-control`, `transfer-ack` | sender <-> tv | per transfer; `transfer-status` per Tizen progress callback | ownership by transferId (server.js:685-698) |
| `source-info` | sender -> tv (cached), server -> tv on `source-request` | on phone route/state change and on every `source-request` | server caches phone sources in `sourceDevices` (server.js:699-715) |
| `source-request` | tv -> server | every `peer-ready`, every `loadDevices()`, every `loadSources()` (app.js:255, 315, 543) | server answers with one WS frame per source, computed with sync fs per source (see 3.3) |
| `navigation-audit-*` | dev tooling | rare | server.js:716-732 |
| `diagnostic` | tv -> server | after every speed test | server.js:733-735 |
| server ping/pong | server -> all | every 30 s, terminate after 2 missed (server.js:741-746) | this is the zombie-session reaper |

### HTTP endpoints the TV hits

| Endpoint | Caller cadence | Caching | Verdict |
|---|---|---|---|
| `GET /api/devices`, `/api/sources` | on screen entry / manual refresh | `no-store` | fine cadence, but sync fs per call (3.3) |
| `GET /api/browse` | per page (limit 60) and per search | `no-store` | heavy per-entry disk work (3.4) |
| `GET /thumbnail` | burst of up to 60 per source page | `private, max-age=86400`, but TV cache-busts retries | 503 storm (2.3) |
| `GET /api/probe`, `/api/hash` | per probe/save action | `private, max-age=300` + server-side mtime-keyed caches | good |
| `POST /api/prepare`, `GET /api/prepare/:id` | TV polls status at 1 Hz for the whole job (app.js:282-284) | `no-store` | chattiest sustained pattern in the system (2.2) |
| `GET /media`, `/prepared/:id`, `/subtitle` | AVPlay range requests | `no-store` / `private, max-age=86400` | range handling correct; keep-alive concern (3.2) |
| `GET /speed-test.bin` | automatically ~1.5 s after every WS connect (app.js:537, 348) | n/a | 16 MiB per reconnect (2.1) |
| `POST /api/logs` | TV every 10 s when queue non-empty, batches of <=200 (app.js:105, 712) | n/a | fine cadence; server-side sync write (3.1) |

Good news first: the architecture is fundamentally right. State changes are pushed over WS, catalogs are paged, probe/hash/thumbnail results are cached and deduplicated in-flight, `/media` does correct single-range 206/416 with HEAD support, and there is no periodic device polling loop on the TV. The problems below are concentrated in a handful of hot spots.

---

## 2. Highest TV-impact findings (protocol behavior)

### 2.1 CRITICAL: 16 MiB speed test on every WebSocket (re)connect

- TV `connectSignal()` `socket.onopen` schedules `runNetworkDiagnostic()` 1.5 s after every successful connection (app.js:537), which XHRs the full 16 MiB `/speed-test.bin` (app.js:348; server.js:577-595). The only guard is "already running against the same base URL".
- TV reconnect is a fixed 2.5 s loop with no backoff and no jitter (app.js:533, 538-540). A flapping desktop service or Wi-Fi blip means: reconnect every 2.5 s, and each success pulls 16 MiB. Ten flaps is 160 MiB of TV radio and heap traffic, plus a `diagnostic` WS message and server log line each time.
- Worse for smoothness: the diagnostic is not gated on playback or an active transfer. A mid-movie WS reconnect (which the TV does silently) fires a 16 MiB burst that competes with the AVPlay `/media` stream on the same server and the same TV NIC. On a TV that measured ~125 Mbps, the burst occupies the link for about a second at exactly the moment buffers are refilling.

Fix: run the diagnostic only on explicit user action (Settings already has it) plus at most once per app session on first connect, and never while `playing` or a transfer is active. Optionally shrink it to 4 MiB; the ratio to the 1.6 MB/s WebRTC floor is still unambiguous.

### 2.2 HIGH: preparation progress is 1 Hz HTTP polling on top of an idle WebSocket

- The TV polls `GET /api/prepare/:id` every 1000 ms for the lifetime of a job (app.js:282 `schedulePreparationPoll(...,delay||1000)`, app.js:284). A transcode of a long film runs for tens of minutes to hours (ffmpeg `-preset medium -crf 20`, media-prepare.js:85), so a single prepare produces thousands of request/response cycles, each a full JSON snapshot with `Cache-Control: no-store` (server.js:452), each generating a structured log line written synchronously to disk (3.1), and each keeping the TV's network stack and JS timer wheel busy.
- The failure path polls faster, not slower: `Math.min(5000, 1000 * pollFailures)` (app.js:284), i.e. 1 s, 2 s, ... capped at 5 s, then gives up after 5 failures. That is a reasonable cap but the steady-state 1 Hz is the problem.
- Meanwhile the server already holds a live WS to the TV in the same process. `PreparationManager` even has a `log` callback invoked on every progress touch (server.js:362, media-prepare.js:302-305 via `schedulePersist`) that could just as easily fan out a `prepare-status` WS frame to `room.tv`.

Fix (ranked): (a) push `{type:'prepare-status', id, state, progress, etaSeconds}` over WS on state change plus a 2-5 s progress throttle, keep HTTP GET as reconnect/recovery fallback only; (b) if staying HTTP, poll at 2-3 s while `remuxing/transcoding`, 1 s only during `probing/queued`, and honor a `Retry-After`-style hint. Either way stop logging every poll at INFO (`prepare_status_completed`, server.js:452 tail) or sample it.

### 2.3 HIGH: thumbnail 503 storm on every source page

- A source page shows up to 60 entries (app.js:11 `remotePageSize=60`); `decorateSourceCards()` swaps in an `<img>` per video immediately (app.js:197), so the TV fires up to ~60 concurrent `GET /thumbnail` requests.
- The server admits 2 active + 4 queued (server.js:173-174) and rejects the rest with 503 `Retry-After: 2` (server.js:258, 542). The TV's `<img>.onerror` cannot see `Retry-After`; it retries up to 3 times at 1.2 s/2.4 s/3.6 s with a cache-busting `retry=N-Date.now()` query (app.js:197). The buster defeats the Tizen browser HTTP cache (the server's 86400 max-age becomes useless on retries), and the retry waves mostly collide with the still-full queue. Net effect: a page of 60 posters costs ~150+ requests, and half the posters still end up as the fallback glyph until the user pages back and forth.
- Server-side extraction itself is sensible (ffmpeg one-frame mjpeg, 12 s timeout, 480 px, in-flight dedup, 64-entry LRU keyed by path+mtime+size, server.js:269-275), so this is purely an admission/protocol mismatch.

Fix: (a) raise the queue limit to at least one page (`BEAMTV_THUMBNAIL_QUEUE=64`) so requests wait briefly instead of erroring; extraction is ~100-300 ms each so a cold page drains in ~10-15 s while cached pages are instant; (b) TV should lazy-load only near-focus cards (it already has spatial focus) and stop cache-busting so the browser cache and the server LRU actually work across paging; (c) optionally add `ETag`/`If-None-Match` (cacheKey is already a perfect ETag) so a re-visited page costs 304s.

### 2.4 MEDIUM-HIGH: per-callback `transfer-status` progress spam

- Tizen download `onprogress` fires per platform tick; the TV sends a WS `transfer-status {state:'progress'}` on every callback with no throttle, plus `persistTransfer()` (a localStorage JSON write) per callback (app.js:386). Only the TV-side log of it is throttled to 2 s (app.js:523).
- The server routes each one to the owning sender and writes an INFO `transfer_message_routed` line synchronously to disk per message (server.js:685-698 with eventLog at :696, sink at 3.1). At 125 Mbps a multi-GB download can run 10+ minutes; at a few callbacks per second that is thousands of WS frames and synchronous disk writes, on the same event loop that is streaming `/media` bytes to the TV.
- When the TV goes to standby mid-transfer the reverse happens: the phone/browser keeps sending `transfer-status` into the room, `room.tv` is null, `delivered=false`, and every undelivered message is logged at WARN (server.js:696) until the sender times out.

Fix: throttle progress emission at the TV to 1/s (and persist the checkpoint at 5 s like playback resume already does, app.js:709); on the server, sample `transfer_message_routed` for `state==='progress'` (log first, last, and every Nth or every 5 s per transferId) and consider dropping undelivered progress silently after the first WARN per transfer.

### 2.5 MEDIUM: three divergent reconnect policies, TV's is the worst

- TV: fixed 2.5 s, no jitter, no cap escalation, forever (app.js:533, 538-540).
- Browser sender: `BatchPolicy.reconnectDelay`, 750 ms -> 10 s with online/offline gating (public/app.js:1071, 1159-1161, 1177-1196).
- Android: exponential 1 s -> 5 min with 0.75-1.0 jitter and reset-after-30 s-stable (beamtv-android/src/com/beamtv/sender/ReconnectBackoff.java:4-15), heartbeat 20 s (SignalClient.java:21).
- On a desktop service restart all three herd back, and the TV additionally fires its 16 MiB diagnostic (2.1). The TV's fixed loop also keeps its radio from ever settling while the desktop is down overnight.

Fix: give the TV the browser's policy (750 ms -> 10-15 s with jitter, reset after stable connection). One shared constant table documented in the protocol doc; see also section 6 on consolidation.

---

## 3. server.js backend findings

### 3.1 CRITICAL: synchronous disk write on every log event, and a log event on every request/message

- `appendDiagnosticBlock` runs `fs.existsSync` + `fs.statSync` + (`fs.renameSync`/`fs.unlinkSync` at rotation) + `fs.appendFileSync` (server.js:42-43). The structured logger sink calls it for every event, plus a synchronous `console.log` (server.js:44-48), which under systemd is a write to the journal socket.
- Every HTTP request produces at least one event (`requestLog`, server.js:52), every WS transfer/signal/source message produces one (server.js:683, 696, 713, 730), and `/api/logs` ingestion appends up to a 2 MiB block in one sync call (server.js:423-424) after a 2 MiB `JSON.parse` (server.js:419), all on the event loop.
- Consequence for the TV: while AVPlay is pulling `/media` ranges, any log burst (a TV diagnostic batch upload, sender progress spam per 2.4, a browse page's worth of completion logs) stalls the readStream->socket pump. This is the most likely backend contributor to seek/buffer hiccups that "shouldn't happen at 125 Mbps".

Fix: replace the sink with a single `fs.createWriteStream(diagnosticsFile, {flags:'a'})`, track the byte count in memory for rotation (rotate by reopening), batch with a small (25-50 ms) flush timer, and never stat per line. Keep `appendFileSync` only for the last-resort error path. This is a ~30-line change with system-wide effect.

### 3.2 HIGH: no keep-alive tuning for AVPlay's range-request pattern

- `http.createServer(serve)` (server.js:638) leaves Node defaults: `keepAliveTimeout` 5 s, `headersTimeout` 60 s, `requestTimeout` 300 s. AVPlay seek behavior is bursts of Range requests separated by playback gaps that routinely exceed 5 s, so the server closes the idle socket and every seek after a pause pays TCP (and connection re-establishment on the TV's constrained network stack) again. On some firmwares a server FIN racing a new request also produces a retried/failed first range request.
- Fix: `server.keepAliveTimeout = 65_000; server.headersTimeout = 70_000;` next to server.js:638. Two lines, direct seek-smoothness win. Consider `requestTimeout = 0` awareness for multi-hour `/media` streams (Node 18+ default 300 s applies to receiving the request, not the response, so streaming is safe; document this).

### 3.3 HIGH: synchronous fs availability checks on request paths and per WS message

- `sourceAvailability` does `fs.statSync` + `fs.accessSync` + `fs.opendirSync/closeSync` (server.js:151). It runs per source on `GET /api/devices` (server.js:462), `GET /api/sources` (server.js:468), `GET /api/source-roots` (server.js:478), and inside the WS `source-request` handler for every source (server.js:706-708), which the TV triggers on every `peer-ready`/screen entry (2x per source per visit).
- On a healthy local SSD this is microseconds. On the failure modes it exists to detect (unplugged USB root, sleeping disk, dead NFS mount) `statSync` can block for seconds, freezing the entire server, including active `/media` streams to the TV. The check is worst exactly when it fires.
- Fix: make availability async (`fs.promises`) with a per-source TTL cache (2-5 s) and a hard timeout (`Promise.race` 500 ms -> "checking"), and reuse the cached value for the WS path.

### 3.4 MEDIUM-HIGH: /api/browse does O(page * dir) disk work and re-reads directories per video

- For each of up to 60 video entries on a page, `catalogVideoEntry` runs `realpath` + `stat` + `adjacentSubtitlesFor` (server.js:240-245, 516), and `adjacentSubtitlesFor` re-`readdir`s the same parent directory once per video (server.js:227). A 60-video folder means 60 identical `readdir(withFileTypes)` calls plus per-`.srt` full-file reads for validation (`validateSrtFile` reads the whole subtitle, server.js:220-224; cached by mtime, cap 512, so first visit pays it all).
- `searchMediaTree` uses `queue.shift()` (O(n) each) and awaits `readdir` strictly sequentially up to 10,000 visited entries per query (server.js:247-254); a search of a big tree serializes thousands of syscall round trips inside one request. It runs on every `q` browse.
- Response is `Cache-Control: no-store` (server.js:517) so the TV re-pays everything when the user pages back.
- Fix: (a) readdir the directory once per browse call and share the entry list across the page's videos; (b) defer SRT content validation to first `/subtitle` fetch (the TV only needs name/label at catalog time); (c) use an index cursor instead of `shift()` and batch readdirs with limited parallelism (the `BoundedWorkQueue` already exists, work-queue.js:3); (d) since entries carry mtime, a short `private, max-age=15` or an ETag over `(dir mtime, offset, limit, q)` would make back-paging free.

### 3.5 MEDIUM: static file serving is buffer-everything, no-store, no ETag

- The fallback static handler `fs.readFile`s the whole file per request and serves everything `Cache-Control: no-store` with no ETag/Last-Modified (server.js:597-609). `public/beanhouse-coco-panther-mushu.png` is 2,066,772 bytes; every browser-sender page load re-downloads 2 MB of cat art plus all JS/CSS. `public/BeamSender.apk` (971 KB) would also be fully buffered if fetched via the static path (the explicit `/BeamSender.apk` route at server.js:409-412 streams the android build copy correctly with ranges).
- TV impact is indirect (the TV widget bundles its own assets), but it wastes the same LAN and server the TV streams over, and it is the cheapest fix in this file: stat + stream + `ETag: size-mtime` + `max-age=300` for `public/`.

### 3.6 MEDIUM: `sourceDevices` roster entries are immortal

- Phone `source-info` registrations are cached in `sourceDevices` and only ever overwritten or flipped to `online:false` on owner-socket close (server.js:21, 629-631, 703). Nothing prunes them: every historical per-install phone ID (reinstalls mint new UUIDs, per SAMSUNG_TV_DEVELOPMENT.md) accumulates forever in `/api/devices` (server.js:462) and in the `source-request` fan-out (server.js:710), growing the TV Devices screen and the WS reply burst. Also survives only until server restart, so behavior differs across restarts.
- Fix: drop offline entries after a TTL (e.g. 24 h) or cap the map, and skip offline entries in the `source-request` fan-out beyond the most recent per name.

### 3.7 LOW-MEDIUM assorted

- `readJsonBody` and `/api/logs` accumulate the body via string concatenation (`raw+=chunk`, server.js:366, 415); fine at 64 KB, wasteful at 2 MiB (each append reallocates). Collect Buffers and `Buffer.concat` once.
- `/api/logs` sanitizes every event through `safeLogValue` on the event loop (server.js:423); a full 2,000-event TV batch is a visible pause. Batches from the TV are <=200 events (app.js:105) so today's exposure is moderate; keep the 200 cap contract in mind before raising client batch sizes.
- Route dispatch is a linear if-chain with several regex executions per request (server.js:403-609); negligible now, but `/media` sits behind ~15 comparisons; put the two hot paths (`/media`, `/thumbnail`) first if the chain grows.
- Range handling in `/media` (server.js:551-561) and `serveRangeFile` (server.js:374-390) is correct for single ranges including suffix ranges and 416 with `Content-Range: bytes */total`; multipart ranges are (reasonably) unsupported. No `If-Range` support: harmless today because `/media` is `no-store`, but if you add ETags, add `If-Range` too so a mid-seek file change cannot splice two versions.
- Default `sourceToken` is hardcoded (server.js:55) and appears in every catalog URL and log-adjacent query string; acknowledged personal-install scope, but any future exposure of 8787 beyond the LAN/tailnet makes this the first thing to rotate to env-only.
- WS `connectionId` uses `Math.random().toString(36).slice(2,9)` (server.js:642): 7 base-36 chars is fine for correlation, but collisions across long uptimes are possible; `crypto.randomUUID().slice(0,8)` is free.

---

## 4. work-queue.js and media-prepare.js

### 4.1 Concurrency and subprocess handling: mostly solid

- `BoundedWorkQueue` (work-queue.js:3-29) is a clean reject-on-overload pool; hash and probe each get 2 workers + 8 queue slots (server.js:177-178). Prepare defaults to 1 concurrent ffmpeg + 8 queued (server.js:339).
- ffmpeg lifecycle is genuinely good: `-nostdin`, progress on pipe:1, stderr tail bounded to 8 KiB (media-prepare.js:493), SIGTERM then SIGKILL after 3 s on cancel and shutdown (media-prepare.js:519-521, 544-546), partials removed on failure (media-prepare.js:454), output verified by re-probe + direct-play gate + sha256 before rename (media-prepare.js:440-450), atomic JSON registry writes with fsync (media-prepare.js:94-100), and restart recovery re-queues interrupted jobs (media-prepare.js:208-244).

### 4.2 MEDIUM-HIGH: transcode CPU competes with live streaming, no priority isolation

- A `transcode` plan runs libx264 `-preset medium -crf 20` up to 4K with `-maxrate 55M` (media-prepare.js:85). On the desktop that also serves `/media`, ffmpeg will happily take all cores; Node's event loop keeps running, but disk bandwidth and CPU scheduling latency degrade `/media` throughput and log-write stalls (3.1) get longer. The TV sees this as buffering during playback while a prepare runs in the background.
- Fix: spawn ffmpeg with reduced priority: `spawn(this.ffmpegPath, args, {stdio:..., detached:false})` plus `nice`/`ionice` wrapping (or `-threads N-1`), at media-prepare.js:472. Also consider pausing active transcodes while a `/media` stream to the TV is open (the server knows; a simple SIGSTOP/SIGCONT gate would do for a personal install).

### 4.3 MEDIUM: prepared/ cache hygiene gaps

- Eviction only runs inside `admit()` when a new job needs space (media-prepare.js:363-382). A prepared file that nobody replaces sits for the full 100 GiB budget forever; there is no TTL sweep and no startup reconciliation of orphan `prep-*.mp4` files whose job fell off the 256-job registry cap (media-prepare.js:162) - `cacheEntries()` sees them for eviction ordering, but only when admission pressure occurs.
- `removeInterruptedPartials` cleans `.partial-` files only for jobs present in the restored registry (media-prepare.js:203-206, 209); a partial belonging to an evicted/never-persisted job leaks until admission pressure happens to... never delete it, since eviction matches only the `prep-*.{mp4,mkv,webm}` pattern (media-prepare.js:387), not `.partial-` files at all. Crash loops can accumulate large partials invisibly.
- Fix: at startup (and daily) sweep `outputRoot` for (a) `*.partial-*` older than 1 h - delete, (b) `prep-*` with no registry entry and mtime older than N days - delete. Ten lines in `restore()`.
- `admit()` disk estimate is sane (1.15x remux / 1.5x transcode, media-prepare.js:364) but `statfs` is called only at admission; a job admitted before a disk-filling event will run ffmpeg to ENOSPC. Acceptable; the failure is classified and the partial removed.

### 4.4 LOW: submit() awaits full initialization

- `submit()` awaits `initialize(job)` (media-prepare.js:296-297), which includes `resolveInput` (realpath/stat or URL validation) and the full probe (up to 20 s local / 6 s remote with retries, server.js:308). So `POST /api/prepare` from the TV can hang for the probe duration; the TV's 30 s timeout (app.js:286) covers it, but returning 202 immediately after `resolveInput` and letting the 1st status poll (or a WS push, 2.2) carry probe results would make the TV's "Sending to Panther" phase snappier and free the HTTP slot.

---

## 5. Reconnect, standby, and zombie-session behavior

- Server-side reaping works: 30 s ping, terminate on second miss (server.js:741-746), `close`/`error` both funnel to `clean()` (server.js:737-738), rooms are deleted when empty (server.js:635), a new TV connection force-closes a stale TV socket with 4001 (server.js:658), transfer ownership is released on sender disconnect (server.js:627), and phone sources are marked offline with owner-socket checks preventing a stale socket from downgrading a newer registration (server.js:628-631). Graceful shutdown closes clients with 1001 and reaps ffmpeg (server.js:750-761). This part of the design is genuinely robust.
- TV standby: Tizen suspends the widget, the WS dies silently, and the server notices within <=60 s. During that window sender `transfer-status`/`signal` messages are dropped with per-message WARN logs (2.4). On resume the TV reconnects (2.5 s loop), re-registers, sends `source-request`, flushes queued terminal statuses (app.js:527, 543), recovers the system download listener, and... fires the 16 MiB diagnostic again (2.1). Every wake-from-standby costs 16 MiB.
- Watchdog interplay: `../BEANHOUSE_WATCHDOG.md` is a development-agent protocol, not a runtime watchdog; nothing in it constrains this server. The runtime watchdogs that matter are the TV's 25 s prepare / 15 s buffering bounds and the 30 s WS ping above; none of them conflict, but note the TV's `poll_failures>=5` prepare abort (app.js:284) can fire during a desktop restart that takes >~15 s even though the durable preparation registry would have recovered the job; a WS push model (2.2) with a "recovering" state would remove that false failure.
- Sender-side: the browser cleans up correctly on `offline` events and defers reconnect while offline (public/app.js:1738, 1177). Android's cooperative pause returns retryable 503s and relies on the TV's Range retry, with bounded jittered backoff. The TV is the only client with a naive reconnect loop.

---

## 6. Android sender parity (skim only, `../beamtv-android/src/com/beamtv/sender/`)

Protocol logic exists in three hand-maintained implementations; divergence risk is the finding, not any single bug:

- WebSocket client: `SignalClient.java` is a from-scratch WS implementation (upgrade validation, frame codec, ping opcode 9 handling at :56, 20 s heartbeat at :21-33). The browser uses native WebSocket; the TV uses native WebSocket. Only Android sends application-level pings; the server pings everyone anyway (server.js:741), so Android's heartbeat is arguably redundant traffic on the phone radio every 20 s (though it also serves as its own liveness detector for the writer thread).
- Range serving: `HttpRoute.java`/`ServedRangeState.java` re-implement the byte-range parsing/progress accounting that server.js:374-390 and :551-561 implement in JS. A subtle mismatch (suffix ranges, 416 semantics) would surface as a TV download bug attributable to "the phone path only".
- Compatibility classifier: `MediaCompatibility.java` (30 assertions) duplicates `media-compatibility.js` (15 fixture cases). These decide green "Direct Play" labels; drift means the phone and desktop disagree about the same file.
- Reconnect policy: `ReconnectBackoff.java` vs `public/batch-policy.js` vs the TV's fixed 2.5 s (2.5).
- Recommendation: do not port code, port the contracts. A single `docs/protocol.md` table of message types, cadences, backoff parameters, and range semantics, plus one shared golden-fixture set (probe JSON -> expected decision; range header -> expected status/Content-Range) consumed by all three test suites. The projects already run fixture-driven tests; pointing them at one fixture directory is cheap and permanently pins parity.

---

## 7. Ranked fix list (TV impact first)

1. **Stop the automatic 16 MiB speed test on every WS connect/reconnect/wake** (app.js:537, 348). Manual + once-per-session, never during playback/transfer. Biggest single removal of pointless TV radio/CPU work.
2. **Make server diagnostics logging async and batched** (server.js:42-48). Sync `statSync`+`appendFileSync` per event, with an event per request and per WS message, is the top backend threat to `/media` streaming smoothness. Write-stream + in-memory size + flush timer.
3. **Set `server.keepAliveTimeout = 65000` (+ `headersTimeout = 70000`)** at server.js:638. Two lines; stops idle-socket churn between AVPlay seek bursts.
4. **Push preparation status over the existing WS; demote HTTP GET to recovery** (app.js:282-284; server.js:362, 437-453). Kills the 1 Hz poll-for-hours pattern and the false "status_unavailable" failure during server restarts.
5. **Throttle TV `transfer-status` progress to 1/s and sample server-side routing logs** (app.js:386, 523; server.js:696). Also stops per-callback localStorage writes on the TV.
6. **Fix the thumbnail admission mismatch**: `BEAMTV_THUMBNAIL_QUEUE` >= page size (server.js:174), TV stops cache-busting retries and lazy-loads near focus (app.js:197), optional ETag from `cacheKey`.
7. **Async, TTL-cached `sourceAvailability`** (server.js:151, 462, 468, 706-708) so a dead mount cannot freeze streaming.
8. **Give the TV real reconnect backoff with jitter** (app.js:533-540), matching `BatchPolicy.reconnectDelay`.
9. **/api/browse: one readdir per page, defer SRT validation, index-cursor search BFS** (server.js:226-254, 516), plus short-TTL caching so back-paging is free.
10. **Nice/ionice (or thread-cap) ffmpeg prepares** so transcodes cannot starve live `/media` streams (media-prepare.js:472).
11. **prepared/ hygiene sweep at startup: orphan partials and registry-less prep files** (media-prepare.js:203-206, 363-392).
12. **Prune immortal offline `sourceDevices` entries with a TTL** (server.js:629-631, 703, 710).
13. **Static serving: stream + ETag + max-age for `public/`** (server.js:597-609); the 2 MB PNG per page load is free bandwidth back.
14. **Buffer-based body collection and off-peak sanitization for `/api/logs`** (server.js:365-366, 413-431).
15. **Cross-product protocol contract doc + shared golden fixtures** to contain Android/browser/TV duplication (section 6).

Items 1-5 are small, surgical diffs with immediate, user-visible TV effect; 6-9 remove the visible poster/browse jank; 10-15 are hygiene that prevents the slow-degradation class of problems.
