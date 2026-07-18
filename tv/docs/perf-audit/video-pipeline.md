# Video-pipeline performance audit — BeanHouseTV + House Courier sender

Auditor lens: TV video-playback pipeline (Tizen 9.0, ARM 32-bit, Chromium 120 web runtime,
Samsung AVPlay hardware plane). Goal: smooth playback and a smooth UI *while* video plays.
Scope: `beamtv/js/app.js`, `beamtv/js/media-parity.js`, `beamtv/js/subtitle-cache.js`,
`beamtv/css/app.css`, sender `server.js`, `media-prepare.js`, `media-compatibility.js`,
`work-queue.js`, `subtitle-format.js`, plus `docs/avplay-capabilities.md`,
`docs/direct-transfer-resume.md`, `docs/player-visual-overhaul.md`, `SAMSUNG_TV_DEVELOPMENT.md`,
`BEANHOUSE_FINAL_AUDIT.md`.

Verdict up front: the media *routing* architecture is sound — direct play by default, no TV-side
transcode, HTTP Range pull as the fast path, WebRTC only as a fallback, remux/transcode delegated
to the desktop. The problems are almost all **main-thread taxes on the TV during playback**
(synchronous localStorage journaling per log event, JS SHA-256, duplicated position persistence,
a 500 ms DOM-touching timer, uncoalesced media-key seeks) and **wasted sender work** (full-file
re-hash on every cache reuse, forced audio re-encode, software-only x264, per-video directory
re-reads). File:line references below; app.js/server.js use one-statement-per-line style so a
line reference is a function reference.

---

## 1. How media reaches the TV, and where the pipeline wastes work

Three paths (confirmed against `SAMSUNG_TV_DEVELOPMENT.md:141-186`):

1. **HTTP Range pull** — desktop `/media` (server.js:544-576) or phone `:8790`; AVPlay streams
   the URL directly, or the Tizen system downloader saves it. Measured ~125 Mbps
   (`BEANHOUSE_FINAL_AUDIT.md:107`). This is the good path.
2. **Desktop prepare** — `/api/prepare` (server.js:433-436) → `PreparationManager`
   (media-prepare.js) probes, classifies (media-compatibility.js), then direct-play passthrough /
   remux / transcode into `prepared/`, served with Range at `/prepared/:id` (server.js:454-459).
3. **WebRTC direct transfer v2** — DataChannel chunks → `.part` file with 1 MiB flushes and
   checkpoints (app.js:565-578). Historically ~1.6 MB/s vs 15.6 MB/s HTTP
   (`SAMSUNG_TV_DEVELOPMENT.md:173`, acceptance matrix line 861). Correct as a fallback; anything
   that pushes users toward it (browser sender default) is a 10x throughput regression by design.

Playback itself: `playMedia` (app.js:639) → `openPlayer` (app.js:640) → `webapis.avplay.open` +
`prepareAsync`, 25 s prepare watchdog and 15 s buffer-stall watchdog (app.js:63, 98-99). Display
rect is fixed 0,0,1920,1080 with LETTER_BOX (app.js:640) — correct for the punch-through plane.
The TV never transcodes (`SAMSUNG_TV_DEVELOPMENT.md:382`). All good.

### Wasted work in the routing layer

- **W1 — Sender re-hashes the entire prepared file on every cache reuse.**
  `readCache` (media-prepare.js:394-416) runs a full-file `sha256(file)`
  (media-prepare.js:403-408) **and** a fresh ffprobe + reclassify (media-prepare.js:411-413)
  every time a preparationKey resolves to an existing cached output — including on *every server
  restart* for every restored `ready` job (`recover`, media-prepare.js:208-218). A 5 GB prepared
  movie costs a 5 GB sequential disk read before the TV gets "Ready from cache". Integrity
  paranoia is fine once; per-reuse it is pure waste. Fix: store `mtimeMs` in the sidecar JSON and
  only re-hash when size or mtime changed (size is already checked at media-prepare.js:402).

- **W2 — Transcode plan force-re-encodes audio that is already direct-play.**
  `ffmpegArguments` transcode branch always emits `-c:a aac -b:a 320k -ar 48000 -ac 2`
  (media-prepare.js:86). `conversion_needed` is frequently video-only (level/bitrate/bit-depth
  excess); the TV plays AC3/E-AC3/AAC 5.1 natively (media-compatibility.js:24). Result: every
  transcode downmixes 5.1 → stereo and burns CPU on an unnecessary audio encode. Same pattern in
  the webm remux branch: `-c:a libopus -b:a 256k` re-encodes even when the source audio is Opus
  or Vorbis-in-webm, both direct (media-prepare.js:54, 77). Fix: choose `copy` per audio stream
  when the classifier marked it direct.

- **W3 — Software-only x264 at up to 4K.** The transcode command is `libx264 -preset medium
  -crf 20` with `maxHeight = min(2160, source height)` (media-prepare.js:57-62, 85). There is no
  `-hwaccel`, no VAAPI/NVENC/QSV encoder option, and prepare concurrency defaults to 1
  (server.js:339). A 2-hour 4K conversion in software x264 medium on a desktop CPU is a
  multi-hour job the user sits through with a progress bar. Since the trigger cases are mostly
  "HEVC level/bitrate over profile" the output could also be HEVC (TV verifies Main10,
  media-compatibility.js:29, 231-233). Fix: env-selectable hw encoder (`BEAMTV_FFMPEG_VENC`),
  or at minimum `-preset veryfast` for the 4K path; offer an explicit 1080p downscale choice.

- **W4 — `unknown` classifications trigger avoidable prepares.** `classifyProbe` flips to
  `unknown` (not green) when *any* of bitrate/level/profile/bit-depth/frame-rate metadata is
  missing (media-compatibility.js:197-246). The single-video `format_upper_bound` bitrate
  fallback (media-compatibility.js:102-108) softens this, but MKVs with unreported stream level
  or pix_fmt still land in "Unknown → Save anyway / Prepare", i.e. a transcode of a file the TV
  would have played. Conservative is defensible; but consider a "probe deeper"
  (`-read_intervals`/`-count_frames` sampled) second pass before surrendering to `unknown`, or a
  "try direct play once" path — AVPlay failure is already handled gracefully with the
  Prepare-for-TV recovery button (app.js:650).

- **W5 — Registry rewrite churn during transcode.** Every ffmpeg `-progress` line (~1/s) calls
  `touch()` → `schedulePersist()` (media-prepare.js:485-488, 302-305, 183-187); `persist()`
  rewrites the whole 256-job registry with two fsyncs *and* first re-reads + rewrites the
  `.previous` backup (media-prepare.js:159-166, 174-176) — every 100 ms debounce window. That is
  up to ~20 registry rewrites/second of pure metadata for one progress bar. Fix: persist
  progress-only changes at ≥5 s; keep the 100 ms path for state transitions.

- **W6 — `/api/browse` re-reads the same directory once per video.** `catalogVideoEntry` →
  `adjacentSubtitlesFor` does `fs.promises.readdir(directory)` (server.js:227) *per video entry*
  in the page (server.js:516, 240-245). A folder with 60 videos = 60 readdirs of the same
  directory + `realpath`/`stat` per entry, plus a **full SRT file read and parse** per adjacent
  `.srt` (`validateSrtFile` reads up to 5 MB, server.js:220-224; cached by mtime afterwards, so
  first browse pays it all). Fix: readdir once per unique directory per request and share the
  listing; validate SRT lazily at `/subtitle` fetch time instead of catalog time.

---

## 2. AVPlay usage: buffers, seeks, codec/container decisions

### Good
- Attempt-scoped listeners (`playbackId !== attemptId` guards throughout app.js:640) prevent
  stale callbacks from touching a replacement title — this is textbook.
- `setBufferingParam` UHD tiers: 10 s/18 s for UHD high-motion or ≥40 Mbps, 8 s/14 s for UHD,
  firmware defaults otherwise, remote-only (app.js:622-623). Sensible, failure-tolerant.
- Timeline scrub is preview-then-commit with a 280 ms debounce and pause-during-scrub
  (app.js:661-662) — exactly right for AVPlay, whose `seekTo` is expensive.
- 1×/2×/4× `setSpeed` subset with per-stream rejection handling (app.js:671) matches the SDK
  reality documented in `docs/avplay-capabilities.md:9-13`.

### Problems

- **A1 (high) — Media-key seek storm: 412/417 bypass the repeat guard and are uncoalesced.**
  The global keydown repeat suppressor only covers keys `[13,37,38,39,40,29443,10009]`
  (app.js:701); MediaRewind/MediaFastForward (412/417) fall through to `handlePlayerKey`
  (app.js:684) which calls `seekBy(acceleratedSeek(...))` (app.js:660) — **one
  `webapis.avplay.seekTo` per key-repeat event**, no debounce, no in-flight coalescing.
  `acceleratedSeek` (app.js:673) enlarges the step but does not reduce the call rate. Holding
  rewind on an MKV issues a burst of overlapping pipeline seeks: stutter, black frames, and on
  some firmware a stuck PAUSED state. Fix: route 412/417 through the same scrub-target +
  debounced-commit machinery as the timeline (`previewSeek`/`commitSeek`), or at minimum track a
  pending relative target and only `seekTo` after 250-300 ms of key silence.

- **A2 (medium) — D-pad seek repeat friction.** For chrome-hidden ←/→ the 300 ms
  `repeatedRemoteKey` suppression (app.js:683, 701) fights the `acceleratedSeek` 500 ms
  acceleration window: held-key repeats (~50-100 ms apart on Tizen remotes) are mostly swallowed,
  so acceleration barely engages from key repeat, only from discrete presses. Intentional or
  not, it makes long scrubs slow; A1's fix (target accumulation) solves this too.

- **A3 (low) — Buffer plan can never fire for the items that need it most.** The plan requires
  `item.playbackProfile` or `size`+`duration` (app.js:622); library duration is only learned
  *during* playback (`updatePlayerUi` app.js:632), and the plan is skipped for all non-UHD
  remote streams. A 1080p high-bitrate stream over Wi-Fi to the phone source gets firmware
  defaults. Consider a modest resume-buffer bump for any remote item whose estimated bitrate
  exceeds ~20 Mbps.

- **A4 (low) — `updateTrackButtons` targets ghosts.** It queries `#player-audio` /
  `#player-subtitles` (app.js:631) which no longer exist in `playerMarkup` (app.js:582 — those
  controls moved into the More menu per `docs/player-visual-overhaul.md`). Harmless null-checks
  today, but it means the "Subtitles: Preparing…" status logic silently does nothing; dead code
  in the hot path.

### Container/codec decisions (sender)
`media-compatibility.js` is the strongest file in the repo: per-stream, table-driven, physical-TV
evidence pinned (media-compatibility.js:10-18), only `direct_play` is green. Two nits beyond W4:
- The remux target picks matroska for everything non-VP8/9 (media-prepare.js:49-55) even when the
  codecs would fit MP4; MKV is fine for this TV, but MP4+faststart gives AVPlay better
  progressive-seek behavior over HTTP. Minor.
- `-movflags +faststart` (media-prepare.js:88) is correct for Range streaming (moov up front) —
  keep it — but note it re-writes the entire output at encode end, so the `prepared/` disk sees
  every transcoded byte twice. Expected cost, just be aware it doubles the end-of-job I/O and
  delays "ready" for large files.

---

## 3. Subtitle pipeline cost

### TV (`subtitle-cache.js`, app.js:600-629)
- Remote sidecars go through the Tizen Download API into a bounded LRU cache (32 files / 32 MB /
  30 days, app.js:609) with in-flight dedup (subtitle-cache.js:94, 113-114) and content
  validation before AVPlay ever sees the path. **No sync XHR anywhere. Good.**
- **S1 (medium) — Synchronous file I/O on the main thread in the inspect path.** The cache
  adapter's `inspect` uses `tizen.filesystem.openFile(path,'r')` + `readString/readData(16384)`
  (app.js:605) — a synchronous 16 KB read + close. It runs (a) during pre-playback discovery for
  every adjacent SRT (app.js:617), (b) on every *cache hit* re-validation during playback
  (subtitle-cache.js:98), i.e. selecting a cached subtitle mid-playback does sync disk I/O on the
  thread compositing the controls. 16 KB is small, but Tizen filesystem IPC is not free; use the
  async `FileHandle.readDataNonBlocking` already used by `hashFileAsync` (app.js:359).
- **S2 (low) — Adjacent-subtitle discovery repeats on every play of the same item.**
  `discoverAdjacentSubtitles` (app.js:617) lists the directory, validates every candidate SRT
  (16 KB read + `validSrtSample` regex parse per file) before *each* local playback — results are
  written to `item.externalSubtitles` but re-derived next time. Cache per item path+mtime.
- `validSrtSample` (subtitle-cache.js:31-44) is bounded at a 16 KB sample — fine; no full-file
  parse on the TV. The heavyweight `validateSrt` full parse lives on the sender
  (subtitle-format.js:18-51) where it belongs (but see W6 for *when* it runs).
- `applyExternalSubtitleDelay` retries on a 100 ms `setTimeout` until state is PLAYING
  (app.js:618) — unbounded in principle, guarded by `playing` in practice. Fine.

### Sender
- `/subtitle` serves ranged text with correct MIME (server.js:520-524). Fine.
- Validation cache keyed on mtime+size, trimmed at 512 (server.js:222-223, 29). Fine. The cost
  problem is placement (W6), not the validator.

---

## 4. UI work during playback (the punch-through story)

The plane setup is right: `body.playing { background:transparent }` and every non-player layer
`display:none!important` (css/app.css:113-115), so AVPlay's video shows through with only the
player overlay composited on top. Then it gets undermined:

- **U1 (critical) — Every log event serializes the whole diagnostics queue to localStorage,
  synchronously, on the main thread.** `logEvent` ends with
  `safeStoreJson('beamtv:diagnostics', logQueue, true)` (app.js:90) where `logQueue` holds up to
  **2000 structured events**. localStorage on Tizen is synchronous browser-process IPC;
  JSON.stringify of a hundreds-of-KB array runs per event. During playback, INFO events fire on
  every seek request/complete (app.js:660-662), every buffering-progress step ≥10 % or 2 s
  (app.js:640), every pause/play (app.js:658), every subtitle action — ~30 `playbackLog` call
  sites — and outside the player **every D-pad focus move logs `focus_moved`** (app.js:682).
  Net effect: each remote press and each player state change pays an O(queue-size) stringify +
  synchronous write while the decoder runs. This is the single largest UI-smoothness defect in
  the app. Fix: persist the queue on a debounce (1-2 s) and on `flushLogs`/`pagehide` only;
  and/or demote `focus_moved` and `seek_*`/`buffering_progress` to an in-memory ring that is
  only persisted when a WARN/ERROR occurs. (`debug-logging-gated` applies: exhaustive logging,
  yes — per-event synchronous journaling, no.)

- **U2 (high) — 500 ms UI timer does layout-dirtying work even with chrome hidden.**
  `playerTimer = setInterval(updatePlayerUi, 500)` (app.js:640); each tick does three synchronous
  `webapis.avplay` IPC calls (`getCurrentTime`, `getDuration`, `getState`), ~8 `getElementById`
  lookups, sets `style.width`/`style.left` in % (layout+paint of the progress bar), rewrites four
  text nodes and three ARIA attributes (app.js:632) — regardless of `playerChromeVisible`.
  `.hidden-controls` is `opacity:0; visibility:hidden` (css/app.css:121) so it doesn't *paint*,
  but style recalc/layout still runs, and the avplay IPC does too. Fix: early-return in
  `updatePlayerUi` when chrome is hidden and no scrub is active (position checkpointing is
  already covered by the 5 s timer, see U3); cache element refs at `playerMarkup` bind time; move
  the progress bar to `transform: scaleX()` and the thumb to `transform: translateX()` so ticks
  are compositor-only.

- **U3 (high) — Resume position persisted twice every 5 s, each time rewriting the whole
  library.** `updatePlayerUi` calls `savePlayerPosition()` when `current` crosses a 5000 ms
  boundary (app.js:632) *and* `resumeCheckpointTimer` does the same every 5 s (app.js:709). For
  local items `savePlayerPosition` → `saveLibrary()` (app.js:652) which JSON-serializes the
  **entire library array** into localStorage. With a large library (scan supports >10 000
  entries, `SAMSUNG_TV_DEVELOPMENT.md:335-340`) that is two multi-hundred-KB synchronous writes
  per 5 s, forever, during every playback. Fix: delete the `updatePlayerUi` path (keep the single
  timer), and checkpoint positions into a small `beamtv:positions` map keyed by media identity
  (the remote path already does exactly this — app.js:652), merging into the library only on
  stop/complete.

- **U4 (medium) — Permanent full-screen gradient over the video plane.**
  `.player-overlay::before` paints a top+bottom vignette across the whole viewport at all times
  while playing, chrome hidden or not (css/app.css:171-177). It permanently darkens the top 18 %
  and bottom 42 % of the picture and forces a full-viewport painted layer above the video. The
  overhaul doc's goal was "video dominant" (`docs/player-visual-overhaul.md:34-36`) — this
  contradicts it. Move the gradient onto `.player-controls` (which already has its own gradient,
  css/app.css:188) so a hidden chrome means a fully transparent web plane.

- **U5 (medium) — Full-page re-renders and thumbnail jobs can land mid-playback.**
  - `writeChunk` re-renders the Transfers route every 4 MiB received (app.js:576) — innerHTML
    rebuild + layout; only when `route==='transfers'`, but the route persists under the player
    overlay, so a background WebRTC transfer during playback re-renders a hidden page repeatedly.
  - `saveDirectResult` on transfer completion calls `render('library')` and
    `createTvThumbnail(saved)` (app.js:577) — a full library render plus a Samsung content-API
    thumbnail extraction — while a video may be playing; and with `beamtv:autoplay` it even calls
    `playMedia(saved)` over the current playback.
  - Signal-channel events call `render(route)` on open/close (app.js:555, 557).
  Fix: gate `render()` and thumbnail pumping on `!playing` (defer with a dirty flag), as
  `queueVisibleThumbnails` already implicitly does at startup.

- **U6 (low) — Countdown interval churns while a modal is up.** `startQueueCountdown` runs a
  1 s interval + 5 s timer (app.js:646) after playback ends — cheap, fine. Toast/modal
  `backdrop-filter: blur(8px)` (css/app.css:159) only appears on modal backdrops, which sit over
  a *stopped* player in every flow I traced — acceptable, but keep blur off anything that can
  coexist with live video (the player menus correctly use opaque `rgba(...,.98)` backgrounds,
  css/app.css:138, 160).

- Focus styling honors the overhaul: fixed-size outline/halo, no transform on
  `.player-action:focus` (css/app.css:295-307) — the scale-jump bug documented in
  `docs/player-visual-overhaul.md:18-19` is genuinely gone. Reduced-motion is respected
  (css/app.css:164, 417).

---

## 5. Transfer/resume mechanics (direct-transfer v2)

Protocol design (docs/direct-transfer-resume.md) is honest and correctly implemented:
fingerprint + transferId validation (app.js:561-562, 571), `.part` naming (app.js:564), 1 MiB
flush+checkpoint (app.js:574, 576), size/checkpoint disagreement → discard (app.js:571
`resolveFile` size check), receipts for idempotent replay (app.js:571), 24 h/5-partial/6 GiB
pruning (app.js:568), 64 MiB reserve (app.js:570-571).

- **T1 (critical) — Final SHA-256 verification is pure-JS on the TV main thread.**
  `finishFile` → `hashFileAsync` (app.js:578, 359) re-reads the completed `.part` in 512 KB
  chunks and hashes with the hand-rolled JS `Sha256` (media-parity.js:27-53). On a 32-bit ARM TV
  a scalar JS SHA-256 manages perhaps 15-40 MB/s *of pure CPU*, so a 4 GB movie ≈ 2-5 minutes of
  near-saturated main thread (the `setTimeout(0)` yield between chunks keeps the UI alive but
  makes it slower still, and each yield is a full task round-trip). If Up Next is playing during
  verification, expect dropped frames and sluggish remote response for the duration. Fixes, in
  order of value: (1) hash **incrementally during receive** — v2 `writeChunk` already has every
  byte in memory (app.js:576) but, unlike the legacy path (`incoming.hasher.update`), v2 defers
  everything to a full re-read at the end; keeping a running hasher per chunk amortizes the cost
  into the (network-bound) transfer and eliminates the re-read entirely — resume just requires
  hashing the prefix once at resume-open, which the *sender* already does for its side
  (docs/direct-transfer-resume.md:3); (2) run the hasher in a Web Worker; (3) both.
- **T2 (medium) — Legacy-path per-chunk JS hashing throttles receive throughput.**
  `writeChunk` runs `incoming.hasher.update(chunk)` inline for protocol-v1 transfers
  (app.js:576). Combined with WebRTC's own main-thread delivery this is a plausible contributor
  to the historical 1.6 MB/s ceiling. Same worker fix.
- **T3 (low) — Checkpoint overhead per MiB.** Each 1 MiB flush does: allocate+copy a combined
  Uint8Array (double copy of every byte, app.js:574), `writeData`, `flush`, then
  `checkpointDirect` → `cleanupDirectTransferState` (iterates + prunes all partials) →
  `persistDirectState` (two localStorage JSON writes) → a JSON checkpoint message
  (app.js:565, 568). At 10 MB/s that's ~10 full prune sweeps and ~20 localStorage writes per
  second. Cheap individually, silly collectively: checkpoint every N MiB or every 1-2 s, and
  don't run the *pruner* on every flush (it only needs to run on begin/finish).
- 4 MiB render cadence — see U5.
- The 64 MiB reserve, remaining-bytes admission on resume, and fail-closed unmatched-storage-unit
  behavior (app.js:571, `SAMSUNG_TV_DEVELOPMENT.md:317-329`) are all correct.

---

## 6. Sender-side prepare pipeline & serving

- `BoundedWorkQueue` (work-queue.js) is clean; probe/hash pools 2+8, thumbnail 2+4 with 503 +
  `Retry-After: 2` (server.js:173-178, 258-268). In-flight dedup on probe/hash/thumbnail caches
  keyed by path:mtime:size with generation-gated invalidation (server.js:269-314, 156) — good.
  Note `drainThumbnailQueue`/`scheduleThumbnail` (server.js:259-268) reimplements
  `BoundedWorkQueue` verbatim; consolidate.
- ffmpeg thumbnail: `-ss 0.1` *before* `-i` (fast seek), single frame, scaled 480, 12 s timeout,
  64-entry in-RAM JPEG cache (server.js:273-275). Fine.
- ffprobe: 6 s timeout remote / 20 s local, 2 remote attempts with backoff
  (server.js:308, media-prepare.js:316-330). Fine.
- Temp-file hygiene in `prepared/`: `*.partial-<rand>` + atomic rename + startup sweep of
  orphans (media-prepare.js:432, 447, 203-206); registry written atomically with fsync
  (media-prepare.js:94-100). Good — the churn issue is frequency (W5), not correctness.
- Cache eviction: LRU-by-mtime under 100 GB cap, protects active jobs, marks evicted jobs failed
  with `CACHE_EVICTED` (media-prepare.js:369-381). Good.
- `/media` and `/prepared` Range handling is correct incl. suffix ranges and 416 with
  `Content-Range: bytes */total` (server.js:549-574, 374-390 — two hand-rolled copies of the same
  parser; unify). Streams use default 64 KB `highWaterMark`; raising to 256 KB-1 MB for media
  paths would cut syscall count at 125 Mbps rates. `Cache-Control: no-store` on `/media`
  (server.js:560) means AVPlay range re-requests are never cacheable — correct for mutable
  sources, but `/prepared` correctly uses `private, max-age=86400` (server.js:379 via
  `serveRangeFile` default). Consistent enough.
- Graceful shutdown checkpoints ffmpeg jobs back to `queued` (media-prepare.js:534-551) — good.

---

## 7. Ranked fixes

Ordered by expected impact on *perceived smoothness* per unit of effort.

| # | Impact | Effort | Fix | Where |
|---|--------|--------|-----|-------|
| 1 | Critical | S | Stop persisting the full diagnostics queue per event: debounce `safeStoreJson('beamtv:diagnostics')` to 1-2 s + flush points; keep immediate persist only for ERROR. | app.js:90 |
| 2 | Critical | M | Hash direct transfers incrementally during v2 receive (running `Sha256` per chunk, prefix-hash once on resume) and/or move hashing to a Web Worker; delete the end-of-transfer full re-read. | app.js:576, 578, 359; media-parity.js:27 |
| 3 | High | S | Coalesce media-key/relative seeks: accumulate a pending target, single `seekTo` after ~280 ms key silence (reuse `previewSeek`/`commitSeek` machinery); include keys 412/417 in the repeat guard. | app.js:660, 673, 684, 701 |
| 4 | High | S | Single 5 s resume checkpoint writing a small per-item positions map, not `saveLibrary()`; remove the duplicate path in `updatePlayerUi`. | app.js:632, 652, 709 |
| 5 | High | S | `updatePlayerUi`: early-return when chrome hidden & not scrubbing; cache element refs; progress bar via `transform:scaleX`. | app.js:632, 640; css/app.css:127-129 |
| 6 | High | S | Sender: skip full SHA-256 + re-probe of cached prepared files unless size/mtime changed (store mtime in `<id>.json`). | media-prepare.js:394-416, 208-218 |
| 7 | Medium | S | Copy compliant audio streams instead of forced AAC-stereo/Opus re-encode in transcode/remux plans. | media-prepare.js:54, 77, 86 |
| 8 | Medium | M | Hardware-encoder option (VAAPI/NVENC) or faster preset for the transcode path; consider HEVC output (TV-verified Main10). | media-prepare.js:85; server.js:171 |
| 9 | Medium | S | Move the permanent `.player-overlay::before` vignette into `.player-controls` so hidden chrome = fully transparent plane. | css/app.css:171-177, 188 |
| 10 | Medium | S | Gate `render()`/`createTvThumbnail`/autoplay side effects on `!playing`; defer with a dirty flag. Lower `writeChunk` render cadence. | app.js:555, 576, 577 |
| 11 | Medium | S | `/api/browse`: one readdir per directory per request; validate adjacent SRTs lazily at `/subtitle` time. | server.js:226-245, 516 |
| 12 | Low | S | Checkpoint direct transfers per ~4 MiB or 1 s; run partial-pruning only at begin/finish, not per flush. | app.js:565, 568, 574 |
| 13 | Low | S | Async (`readDataNonBlocking`) subtitle inspect; cache adjacent-subtitle discovery per item path+mtime. | app.js:605, 617 |
| 14 | Low | S | Throttle prepare-registry persistence for progress-only updates to ≥5 s. | media-prepare.js:183-187, 485-488 |
| 15 | Low | S | Housekeeping: dedupe Range parsers, replace thumbnail mini-queue with `BoundedWorkQueue`, remove dead `#player-audio`/`#player-subtitles` queries, raise media read-stream highWaterMark. | server.js:259-268, 374, 549; app.js:631 |

### What I did *not* find (credit where due)
No sync XHR anywhere on the TV; no transcoding on the TV; no polling with `sleep`-style busy
loops; no unbounded caches; correct attempt-scoped AVPlay listeners; correct punch-through base
styling; correct Range/416 semantics on both ends; the WebRTC sender derives chunk size from
negotiated SCTP `maxMessageSize` (`SAMSUNG_TV_DEVELOPMENT.md:478-480`). The pipeline's *shape*
is right — it's the per-event and per-reuse taxes that need removing.

*Caveat: items 1-5 and 9 are asserted from code + Tizen platform behavior; final confirmation
needs on-device profiling (web inspector timeline on the example-tv), which the audit
program itself flags as outstanding physical acceptance (`BEANHOUSE_FINAL_AUDIT.md:114-131`).*
