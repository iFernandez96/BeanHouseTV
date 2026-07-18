# BeanHouseTV JS runtime performance audit

Scope: `js/app.js` (713 dense lines, 373 KB), `js/home-rails.js`, `js/ambient-cats.js`,
`js/spatial-navigation.js`, `js/subtitle-cache.js`, `js/media-parity.js`,
`js/product-parity.js`, `js/preparation-request.js`, `js/structured-logging.js`,
`index.html`. Target: Samsung example-tv, Tizen 9.0, TV Chromium 120, weak
ARM 32-bit CPU, memory-starved web runtime. Lens: main-thread cost, timers, DOM
churn, event handling, memory, network, startup. All line references are against
the current files (dense one-statement-per-line style; a "line" is often a whole
function).

Verdict up front: the app's feature logic is disciplined (bounded queues,
generation guards, serial thumbnail pump), but the **diagnostics subsystem is a
runtime tax on every single interaction**, several code paths do **full-page
`innerHTML` rebuilds from high-frequency callbacks**, and the **pure-JS SHA-256
path can saturate the main thread for minutes** after every transfer. On a weak
TV CPU those three things together are the difference between "snappy" and
"mushy D-pad".

---

## 1. The logging subsystem is the single biggest runtime tax (CRITICAL)

### 1.1 Every log event re-serializes the entire 2,000-event queue to localStorage

`app.js:90` — `logEvent()` ends with:

```js
logQueue.push(item);
...
safeStoreJson('beamtv:diagnostics', logQueue, true);
```

`safeStoreJson` (`app.js:24`) is `localStorage.setItem(key, JSON.stringify(value))` —
fully synchronous, on the main thread, for the **whole queue** (cap 2,000
envelopes). Each envelope is doubled in size by design (see 1.4), so a full
queue is easily 1–3 MB of JSON. `JSON.stringify` of that plus the synchronous
localStorage disk write on this CPU is plausibly 30–200 ms **per logged event**.

This would be tolerable if logging were rare. It is not:

- `app.js:682` — `focusMove()` logs `INFO navigation focus_moved` on **every
  D-pad arrow press** on every screen.
- `app.js:683` — `repeatedRemoteKey()` logs `INFO key_repeat_suppressed` for
  **every suppressed key repeat**. Holding a D-pad key produces a steady stream
  of log events whose entire purpose is to say "I ignored a key" — each one
  re-stringifying the whole queue.
- `app.js:660/661/662` — every seek press logs `seek_requested` +
  `seek_completed`/`seek_failed`. Accelerated repeat seeking (`app.js:673`)
  means seek spam is exactly when the CPU is busiest (AVPlay seeking).
- `app.js:247` — `logUiInteraction` logs every button activation (capture-phase
  listener at `app.js:685`).
- `app.js:284` — preparation polling logs `INFO job_progress` **every second**
  for the entire duration of a remux/transcode.
- `app.js:536-538` + `app.js:164` — when the desktop is offline, the WebSocket
  loop emits `connect_requested` + `connection_status` + `disconnected` roughly
  every 2.5 s, forever (see §5.1). Each is a full-queue serialize. An idle TV
  with House Courier off is rewriting megabytes to flash ~once per second, all
  night.

**Fix (highest impact in the whole audit):** decouple queue persistence from
`logEvent`. Persist at most once every 5–10 s (piggyback on the existing
`logFlushInterval`), plus on `pagehide`/`orderlyShutdown`/ERROR severity. That
converts thousands of megabyte-scale stringify+write operations per session
into a handful, with identical durability semantics in practice (the existing
guarantee is already best-effort: a hard crash loses the tail either way).

### 1.2 Hot-path INFO logging should not exist at all

Even after batching persistence, `envelope()` (`structured-logging.js:60-69`)
runs `sanitize()` over the details object — and `bounded()`
(`structured-logging.js:12-23`) runs **eight sequential global regex passes**
over every string field (auth headers, bearer tokens, query secrets, quoted
assignments ×2, bare assignments, emails). For WARN/ERROR,
`suppressDuplicateLog` (`app.js:89`) additionally computes `dedupKey`
(`structured-logging.js:71-77`) — a full stable-stringify of details and error.

Per-keypress and per-repeat events (`focus_moved`, `key_repeat_suppressed`,
`control_activated`, per-poll `job_progress`) should be removed or gated behind
a debug flag (the project's own convention: exhaustive logging, DEBUG-gated).
D-pad latency is the one thing a TV app must never sacrifice to telemetry.

### 1.3 Startup pays the logging tax too

`app.js:31` — at parse time, before first render, the entire persisted queue
(up to 2,000 events, JSON.parsed at `app.js:9` via `loadJson`) is **re-mapped
through `structuredLogging.envelope`** — 2,000 × sanitize × 8-regex-passes —
then `app.js:49` immediately re-stringifies and rewrites all of it to
localStorage. That is potentially hundreds of milliseconds of main-thread work
that delays first paint and does nothing user-visible. Re-enveloping restored
events is only needed at upload time; do it lazily in `flushLogs` on the ≤200
events per batch, or version-stamp the stored queue and skip the migration when
already current.

### 1.4 The envelope doubles its own weight

`structured-logging.js:62-68` — every envelope stores `details` **and**
`context` (same object → serialized twice), `timestamp` and `time`, `severity`
and `level`, `operation` and `event`. Storage, the per-event stringify of §1.1,
and every upload batch all pay ~2× for compatibility aliases. Strip the aliases
at persist time and re-add them only in the upload payload if the collector
still needs them.

### 1.5 `flushLogs` ignores its own backoff and never sleeps

- `app.js:712` — `logFlushInterval = setInterval(flushLogs, 10000)` runs
  forever, including while `document.hidden`.
- `app.js:105` — `flushLogs()` fires a fetch (15 s timeout) whenever the queue
  is non-empty. It never checks `diagnosticHealth.retryAt`, so the exponential
  backoff written by `scheduleLogRetry` (`app.js:103`, 15 s → 120 s) is
  **defeated by the 10-second interval**: with the collector unreachable the TV
  attempts an upload every 10 s indefinitely — a slow retry storm that also
  keeps the Wi-Fi radio and CPU awake.

**Fix:** in `flushLogs`, early-return when `Date.now() < diagnosticHealth.retryAt`
(unless `logManualSend`); skip the interval tick while `document.hidden`.

---

## 2. Full-page `innerHTML` rebuilds from high-frequency callbacks (CRITICAL)

`render()` (`app.js:246`) does `page.innerHTML = views[route]()` and then runs a
~15-pass enhancement stack: `decorateUiIcons`, **`brandify` twice** (the same
call appears twice in `render()` — once before, once after enhancements; each
walks every text node recursively applying two regex replaces, plus a
`querySelectorAll('[aria-label],[title]')` sweep, `app.js:163`),
`decorateSourceCards`, `renderSourcePager`, `renderLibraryPager`,
`enhanceTransferHistory`, `enhanceTransferQueue`, `enhanceDirectPartials`,
`enhanceScanState` (which itself fans into `enhanceLibraryGrouping`,
`enhanceSourceSearch`, `enhanceDiagnosticHealth`,
`enhanceStorageOperationProgress`), `enhancePlaybackQueueActions`,
`enhanceNetworkDiagnostics` (+`enhanceSubtitleCacheControls`),
`decorateMediaAvailability`, then `bindActions` (~20 separate
`document.querySelectorAll` passes, `app.js:248`), `bindLibraryViewMenus`,
`bindDeviceActions`, `bindLogActions`, `bindPlaybackQueueActions`,
`queueVisibleThumbnails`. On the 48-card library grid this is thousands of node
allocations, dozens of full-DOM query storms, and a layout/style invalidation —
per call.

That would be acceptable at navigation frequency. It is invoked from
**progress callbacks**:

- `app.js:386` — `systemDownloadListener().onprogress` calls
  `persistTransfer()` (a stringify+localStorage write) **and
  `render('transfers')` on every Tizen download progress event** while the
  Transfers screen is visible. Firmware progress callbacks commonly fire
  several times per second → several full-page rebuilds per second for the
  entire duration of a download. `onpaused` does the same.
- `app.js:323` — `runStorageOperation` calls `render('storage')` **before every
  single file** in a bulk delete/move/copy. `views.storage` includes
  `storageCleanupMarkup()` (`app.js:182`) which re-sorts a copy of the entire
  library by size and re-emits a row per title — O(items × library log library)
  full-page rebuilds for one bulk operation.
- `app.js:396-403` — `maybePaintScanProgress` throttles to 500 ms, but the
  "paint" is again a full `render(route)` during the entire library scan.
- `app.js:314` — `updateSourceDevice` calls `render('devices')` /
  `render('sources')` on **every `source-info` WebSocket advertisement** from
  the phone (phones re-advertise periodically), even when nothing changed.
- `app.js:344` — `readStorage`'s `complete()` unconditionally calls
  `render(route)` regardless of route, so any storage refresh repaints whatever
  screen you're on and yanks DOM state.

The codebase already contains the correct pattern:
`paintPreparationProgress` (`app.js:276`) updates progress text/bars via
targeted `[data-preparation-*]` selectors without rebuilding, and
`updatePlayerUi` (`app.js:632`) patches player nodes in place.

**Fix:** give the transfer card, scan notice, and storage-operation notice the
same treatment: render the shell once, then patch
`transfer-bar`/`transfer-detail`/counters in place from `onprogress`, scan
ticks, and per-file storage callbacks. Delete the duplicate `brandify(page)`
call in `render()`. Diff-check `updateSourceDevice` (skip render when the
merged record is unchanged).

### 2.1 O(n²) per-render passes over the library

- `app.js:245` — `decorateMediaAvailability` does `library.filter(...)` **per
  card** (48 cards × N library items every library render).
- `app.js:206` — `enhanceLibraryGrouping` repeats the same per-card
  `library.filter`.
- `app.js:487-493` — `queueVisibleThumbnails` iterates all cards then the whole
  library, per render.
- `app.js:244/248/691` — `data-media`/queue handlers each re-filter the library
  by `detailPath` on every activation.

**Fix:** build one `pathToItem` map (and `mediaIdToItem`) per render and share
it across the enhancement passes. Trivial change, removes the quadratic factor
that will bite as the library approaches its 10,000-entry design target.

### 2.2 Layout thrash — mostly clean, one systemic risk

Reads (`getBoundingClientRect`) and writes are not interleaved inside any
single pass — good. But the enhancement stack itself alternates
"append box → next enhancement queries DOM → append box" after a fresh
`innerHTML`, so the first `getBoundingClientRect` in a subsequent
`focusMove`/`restoreFocusedControl` (`app.js:195`) forces the full initial
layout. Unavoidable with this architecture, but it's another reason renders
must not happen at callback frequency.

`app.js:640` — `document.body.offsetWidth;` in `openPlayer` is a deliberate
one-shot forced reflow (class flush before player mount). Acceptable.

---

## 3. Timer and interval inventory

| Timer | Where | Period | Runs when idle/hidden? | Verdict |
|---|---|---|---|---|
| `logFlushInterval` | app.js:712 | 10 s | **Yes, forever** | Ignores backoff (§1.5); network attempt every 10 s when collector down; should respect `retryAt` + skip hidden |
| WS reconnect (`signalReconnectTimer`) | app.js:536,538 | fixed 2.5 s | **Yes, forever** | No backoff, no jitter, logs 2–3 events per attempt (§5.1) |
| `resumeCheckpointTimer` | app.js:709 | 5 s | Yes (early-returns when not playing) | Cheap guard, but during playback it **duplicates** the checkpoint already done by `updatePlayerUi` (§3.1) |
| `transferStallTimer` | app.js:710 | 5 s | Yes | Cheap check; fine |
| `playerTimer` (`updatePlayerUi`) | app.js:640 | 500 ms | playback only | ~8 `getElementById` + 3–4 AVPlay calls per tick; runs even while controls are hidden — gate the DOM writes on `playerChromeVisible` |
| `controlsTimer` | app.js:633 | 5 s one-shot | playback only | Fine |
| `seekTimer` (commit) | app.js:661 | 280 ms one-shot | playback only | Fine |
| `queueAdvanceInterval` | app.js:646 | 1 s, ≤5 ticks | countdown only | Fine |
| `preparationPollTimer` | app.js:282-284 | 1 s | while preparing, paused on hidden? **No** — keeps polling in background (visibilitychange at 708 only *restarts* it on show) | Add `document.hidden` skip; drop the per-poll INFO log |
| `scanResumeTimer` | app.js:465 | 750 ms one-shot | not while hidden (guarded) | Fine |
| thumbnail pump | app.js:496 | 40 ms between jobs | queue only | Serial, well designed |
| toast timers | app.js:165 | one-shot | n/a | Fine |
| ambient director timer | ambient-cats.js:26-27 | 9–60 s one-shot | paused on hidden/route change via `syncAmbientDirector` (app.js:138) | Well designed |

### 3.1 Double resume-checkpointing during playback

During local playback **two** independent mechanisms save position every ~5 s:
`updatePlayerUi`'s 5-second bucket check (`app.js:632`,
`Math.floor(current/5000)!==Math.floor((current-500)/5000)` → `savePlayerPosition`)
and `resumeCheckpointTimer` (`app.js:709`). `savePlayerPosition`
(`app.js:652`) for local items is `saveLibrary()` — a `forEach` over the whole
library recomputing `source` (`app.js:112`) plus a **full-library
JSON.stringify + localStorage write**. For remote items it's
`saveRemotePlaybackState` (`app.js:119`) which stringifies the 500-entry
`remotePlaybackState` map *and* the 100-entry `remoteRecents` list. So playback
steady-state = two full-structure serializations every five seconds, forever.
Remove one mechanism and make the remaining one write only the touched record
(or at minimum drop `saveLibrary`'s per-call `forEach` source recompute).

---

## 4. Event handling and D-pad latency

### 4.1 Key repeat is rate-limited — then wastes the savings on logging

`app.js:683` — `repeatedRemoteKey` suppresses repeats within 300 ms (so held
keys move focus ~3×/s: deliberate, sane for a weak CPU). But each suppression
emits a log event (§1.2), so the suppression path costs almost as much as the
move it suppressed. Delete that log.

### 4.2 `focusMove` per-keypress cost

`app.js:682` — every arrow press: `querySelectorAll` over all
buttons/inputs in scope, `getBoundingClientRect()` **per item** (60+ rects on
the library grid), spatial scoring in `spatial-navigation.js:12-44` (fine —
linear, allocation-light), then `logEvent`. The rect sweep after a settled
layout is a batched read (no thrash), but on this CPU 60–120 rects + scoring +
the §1.1 log persist is what makes held-key navigation feel gluey.

**Fixes, in order of payoff:** (1) remove the per-move `logEvent`;
(2) restrict the candidate query to the active region first (sidebar vs
`#page` vs modal) instead of rect-ing every focusable in the document —
`navigationRegion` already exists (`app.js:675`); (3) optional: memoize rects
between repeats of the same direction within ~500 ms since layout hasn't
changed.

### 4.3 Thirteen document-level capture click listeners

`app.js:685-697` — 13 separate capture-phase `click` listeners, each walking
`parentNode` chains independently. Functionally fine (added once, no leak), but
every remote "select" runs 13 ancestor walks; consolidate into one delegated
dispatcher when convenient. Low priority.

### 4.4 MutationObserver churn during playback

`app.js:703` — a `MutationObserver` (`childList:true, subtree:true`) on
`modalRoot` re-runs `ensureDialogLabels` (`app.js:327`,
`querySelectorAll('[role="dialog"]')` + heading checks) on **every mutation**.
During playback the player lives inside `modalRoot`, and `updatePlayerUi`
mutates text nodes every 500 ms — so the observer + a dialog-label sweep fires
twice a second for the whole movie, plus on every progress-bar width change.
`document.addEventListener('focusin', ...)` (`app.js:702`) triggers the same
sweep on every focus change. Debounce the observer, or mark the player root as
already-labeled and early-return.

### 4.5 Listener hygiene — clean

Handlers are assigned as `element.onclick = ...` on freshly created nodes, so
`innerHTML` teardown cannot leak listeners. `lastFocus` (`app.js:329`) can
briefly pin a detached subtree until the next modal cycle — harmless.
`destroyAmbient`/`suspendAmbientForPlayback` (`app.js:137,145`) null out image
handlers and remove `src` — correctly prevents both GIF decode and pinned image
buffers. Good.

---

## 5. Network behavior from the TV

### 5.1 WebSocket reconnect: fixed 2.5 s, no backoff, no hidden-check, log storm

`app.js:536,538` — every failure/close schedules `connectSignal` in exactly
2500 ms, forever, even while the app is hidden. Each cycle emits
`connect_requested` (535), `connection_status` via `status()` (164/534), and on
close `disconnected` (538) + `markAllSourceDevicesOffline` (313: rewrites
`beamtv:source-devices` to localStorage and re-renders sources/devices if
visible). With House Courier off, that's a socket attempt + several
localStorage writes every 2.5 s indefinitely.

**Fix:** exponential backoff with jitter (2.5 s → 60 s cap, reset on success —
the Android companion already does exactly this per
`SAMSUNG_TV_DEVELOPMENT.md`), skip attempts while `document.hidden` (reconnect
immediately on visibility restore), and log state *transitions* only, not
every attempt.

### 5.2 16 MiB speed test on every socket open

`app.js:537` — 1.5 s after **every** successful `register`, the TV downloads
`/speed-test.bin` (16 MiB) into an ArrayBuffer (`runNetworkDiagnostic`,
`app.js:348`). If the connection flaps (the known host-tab flapping issue),
each flap costs a 16 MB download, a 16 MB allocation spike on a memory-starved
runtime, and ~1–2 s of network contention with whatever is actually streaming.
Run it once per app session (or when the route changes / on demand from
Settings), not per connect.

### 5.3 Polling patterns — mostly sane

- Preparation poll: 1 Hz with 5-failure cap and error backoff
  (`app.js:282-284`) — fine, minus the per-tick INFO log and missing hidden
  gate (§3 table).
- Device/source loads are on-demand with request-generation guards — good.
- Thumbnail retry (`app.js:197`): 3 attempts with increasing delay and
  cache-buster — fine.
- Log upload: see §1.5 — the one genuine retry-storm.

### 5.4 Payload sizes

Log upload batches are capped at 200 events (`app.js:105`) but each event is
~2× necessary size (§1.4), and the body is built with a full
`JSON.stringify({device:'tv',events:batch})` on the main thread — at 200
double-weight envelopes this is a repeated multi-hundred-KB stringify. Alias
stripping (§1.4) halves it for free.

---

## 6. Memory

### 6.1 Unbounded: `beamtv:remote:<url>` localStorage keys

`app.js:652` (`safeStoreText('beamtv:remote:'+playerItem.remoteUrl, ...)`),
also written at `app.js:651` and read at `app.js:151/248`. One localStorage key
is created **per remote URL ever played and never deleted** — URLs include
tokens/paths so they're long, and prepared/phone URLs churn per session. This
is the only genuinely unbounded store in the app (everything else is capped:
logQueue 2,000, libraryArchive 3,000, remotePlaybackState 500, trackPreferences
500, remoteRecents 100, transferQueue 100, retryOffers 50, transferHistory 20,
directReceipts 7-day TTL). Slow-growing, but on a TV localStorage quota it
eventually poisons every `safeStoreJson` with quota errors (which then toast
"storage is full", `app.js:24`). These keys are legacy — `remotePlaybackState`
already stores position by mediaKey. Migrate and delete them, or prune keys
with prefix `beamtv:remote:` on startup.

### 6.2 The 2,000-event log queue is a standing ~1–3 MB heap + flash resident

Halve the cap or strip aliases (§1.4); on a 497 MB-free TV runtime the heap
copy plus the string being built by every §1.1 stringify (2× queue size during
the call) is real churn pressure.

### 6.3 GIF decoding on the home screen

`app.js:124-135` + assets: the sleep loop keeps up to six animated GIFs live on
Home (3 sleepers + 3 zzz, 12–36 KB each — fine), but scene GIFs run to ~1 MB
(`cats-playfight.gif` 964 K, `cats-red-dot.gif` 876 K). TV Chromium decodes GIF
frames on the CPU; a 1 MB multi-second GIF at full hero size is a continuous
decode load precisely on the screen where the user navigates most. Mitigations
already present are good (scenes only every 40–60 s, `src` removed 350 ms
after deactivation at `app.js:134`, everything parked while playing/hidden/
reduced-motion). Consider re-encoding the two big GIFs smaller/shorter, and
skipping scene GIFs entirely whenever a transfer or hashing is active
(`transfer || incoming`) — the CPU is already spoken for then.

### 6.4 Transient allocation hotspots

- `flushChunks` (`app.js:574`) allocates a combined `Uint8Array` up to 1 MiB per
  flush — acceptable, bounded.
- `runNetworkDiagnostic` — 16 MiB ArrayBuffer (§5.2).
- `Sha256._block` — see §8.1, the worst allocator in the codebase.
- `subtitle-cache.js:118` `snapshot()` = `JSON.parse(JSON.stringify(metadata))`
  per Settings render — tiny, fine.

---

## 7. Startup: what runs before first paint / first interaction

Sequence (`app.js:3-63`, then 712):

1. **Synchronous at script parse:** ~20 `loadJson` calls — full `JSON.parse` of
   library, library-archive (≤3,000 entries), diagnostics (≤2,000 events),
   playback-queue (≤1,000 refs incl. history), remote-recents, track-preferences
   (≤500), source-devices, direct-partials, scan-checkpoint, etc. Potentially
   several MB of synchronous parsing before anything renders.
2. `app.js:31` — the 2,000-event re-envelope pass (§1.3) plus `app.js:49`
   re-store. The single worst pre-paint item; defer it.
3. `app.js:7` — `recoverPlaybackQueue(normalizePlaybackQueue(...))` deep-copies
   the queue twice (every `queue*` helper at `app.js:73-87` clones via
   `normalizePlaybackQueue`; fine at ≤500 items but it is a full re-validate
   per operation).
4. `app.js:712` — `migrateLocalMediaIds`, `persistPlaybackQueue`,
   `cleanupDirectTransferState`, `getRemoteSubtitleCache()` (which kicks a
   `recover()` → prune chain), `logEvent(app_start)` (first full-queue persist),
   `render('home')`, then `readStorage(...)` whose completion fires
   `recoverSystemDownload + recoverPreparation + connectSignal +
   reconcileLibrary` — i.e. the **full incremental storage scan starts
   immediately at boot**, competing with first interaction.
5. `app.js:475` — during that scan, **after every single directory listing** the
   code runs `persistScanCheckpoint` + `saveLibrary()` + `saveLibraryArchive()`
   — three full-structure stringify+localStorage writes per directory, plus
   `saveLibrary`'s O(library) source recompute (`app.js:112`). A media tree
   with hundreds of folders multiplies a full-library serialization by every
   folder. This is the second-biggest sustained main-thread consumer after
   §1.1.

**Fixes:** (a) defer the log re-envelope to flush time; (b) delay
`reconcileLibrary` ~3–5 s after first paint (the checkpoint system already
makes it restartable); (c) in `runIncrementalScan.step`, persist the checkpoint
every N directories / every 2 s instead of per listing, and only `saveLibrary`
when `mergeIncrementalMedia` actually changed something (track a dirty flag);
(d) drop `saveLibrary`'s unconditional `forEach` source rewrite — compute
`source` when items are created/moved instead.

Also note `index.html:30-39` loads eight separate scripts plus 373 KB `app.js`
without `defer` (bottom-of-body, so paint-blocking only for the empty shell) —
acceptable; concatenating/minifying would shave parse time but is below the
other items.

---

## 8. Main-thread blockers > 16 ms

### 8.1 Pure-JS SHA-256 allocates a typed array per 64-byte block (CRITICAL)

`media-parity.js:32` — `Sha256.prototype._block` begins with
`var words=new Uint32Array(64)` — a fresh 256-byte typed array **per 64-byte
block**. Hashing a 1 GB file allocates ~16.7 million Uint32Arrays (4+ GB of
transient allocation) and the GC pressure alone will dwarf the hash math on
this CPU. Hoist `words` to the instance (allocate once in the constructor).
One-line fix, order-of-magnitude improvement to every hashing path.

Where hashing hits the main thread:

- `hashFileAsync` (`app.js:359`) — post-download verification reads the entire
  saved file in 512 KB chunks, hashing each, yielding only via
  `setTimeout(step,0)`. Each 512 KB update is a solid burst of JS (tens of ms
  on this CPU), and the zero-delay chaining means the main thread is
  effectively saturated for the whole hash of a multi-GB file — minutes of
  mushy UI immediately after every completed transfer, exactly when the user
  wants to press Play. After fixing the allocation, either raise the chunk to
  1–2 MB with a real ≥16 ms yield between chunks, or move hashing to a Web
  Worker (TV Chromium 120 supports workers; `media-parity.js` is already
  UMD-packaged and dependency-free — it can be imported by a worker as-is).
- `writeChunk` (`app.js:576`) — legacy direct transfers hash every incoming
  WebRTC chunk inline on the main thread *while receiving*. v2 defers hashing
  to `finishFile` → `hashFileAsync`. Same worker recommendation.

### 8.2 Big synchronous JSON work

Every `safeStoreJson` of a large structure is a synchronous stringify+write:
diagnostics queue (§1.1), library per directory during scan (§7.5), library
every 5 s during playback (§3.1), `remotePlaybackState` + `remoteRecents` per
remote checkpoint (`app.js:119`). Individually 5–50 ms on this CPU; the fix is
frequency (batching/dirty flags), covered above.

### 8.3 `brandify` full text-node walks

`app.js:163` — recursive walk of every text node with two regex replaces, run
**twice per render** (§2) and once per modal (`app.js:328`). After deleting the
duplicate call, consider doing the branding substitution in the string
templates instead of post-processing the DOM.

### 8.4 Scan directory sort

`app.js:475` — `files.slice().sort(localeCompare)` per directory. Fine for
normal folders; a flat 10,000-file directory would be a single long task
(locale-aware compare is slow on this ICU build). Acceptable risk; note only.

---

## 9. What is already good (so it doesn't get "fixed" into regressions)

- Serial thumbnail queue with 40 ms spacing and visible-page-only generation
  (`app.js:487-522`) — exactly right for `tizen.content`.
- Generation/attempt guards everywhere (`playbackId`, `sourceRequestId`,
  `preparationGeneration`, `queueAdvanceGeneration`) prevent stale-callback
  work and stale renders.
- Ambient system pauses on hidden/playing/reduced-motion and strips `src` from
  inactive images (`app.js:134-138,145`).
- Buffering log throttles (`app.js:640` onbufferingprogress: ≥10 % or ≥2 s),
  transfer status throttle (`app.js:523`: 2 s), scan paint throttle
  (`app.js:396`: 500 ms), key-repeat throttle (`app.js:683`).
- All persistent stores except `beamtv:remote:*` are size-bounded with LRU-ish
  eviction.
- `writeChunk` buffers to 1 MiB before filesystem writes and throttles its
  render to every 4 MiB (`app.js:576`).
- `orderlyShutdown` (`app.js:699`) clears every timer/listener it created.

---

## 10. Ranked fixes

| # | Fix | Where | Effort | Impact |
|---|---|---|---|---|
| 1 | Batch diagnostics persistence: stop `JSON.stringify`-ing the whole 2,000-event queue on every `logEvent`; persist on interval/flush/error/pagehide only | app.js:90 | S | Removes the per-interaction main-thread tax across the entire app; biggest single win |
| 2 | Delete hot-path INFO logs: `focus_moved`, `key_repeat_suppressed`, per-seek, per-poll `job_progress`, per-reconnect-attempt events (or gate behind a debug flag) | app.js:682, 683, 660-662, 284, 535-538 | S | Directly fixes D-pad and seek responsiveness |
| 3 | Patch transfer/scan/storage-op progress in place instead of `render()` — reuse the `paintPreparationProgress` pattern | app.js:386, 323, 396-403 | M | Eliminates several full-page rebuilds per second during downloads/scans/bulk ops |
| 4 | Hoist `words` Uint32Array into the `Sha256` instance; then bigger chunks + real yields (or a Worker) for `hashFileAsync` | media-parity.js:32, app.js:359 | S / M | Post-transfer minutes-long main-thread saturation → near-background |
| 5 | Scan: checkpoint/save every N directories with a dirty flag, not per listing; drop `saveLibrary`'s per-call source rewrite; delay first scan past first paint | app.js:475, 112, 712 | M | Startup and background-scan smoothness on large libraries |
| 6 | WS reconnect: exponential backoff + jitter, skip while hidden, log transitions only | app.js:536-538, 313 | S | Kills the idle-offline churn loop (also relevant to the known connection-flapping work) |
| 7 | `flushLogs`: honor `diagnosticHealth.retryAt`; pause the 10 s interval while hidden | app.js:105, 712 | S | Ends the collector-down retry storm |
| 8 | Run the 16 MiB speed test once per session / on demand, not per socket open | app.js:537 | S | Removes repeated 16 MB downloads + allocation spikes on flapping links |
| 9 | Defer/eliminate the startup re-envelope of the persisted log queue (version-stamp or envelope-at-flush) | app.js:31, 49 | S | Hundreds of ms off time-to-first-paint |
| 10 | Strip `details`/`context`, `time`/`timestamp`, `severity`/`level`, `event`/`operation` duplication from stored envelopes | structured-logging.js:62-68 | S | Halves log storage, stringify cost, and upload payloads |
| 11 | Single `brandify` pass per render (delete the duplicate call); ideally brand in templates | app.js:246, 163 | S | Two full text-node walks → zero-to-one |
| 12 | Build a `path→item` map per render; share it across `decorateMediaAvailability`, `enhanceLibraryGrouping`, `queueVisibleThumbnails`, click handlers | app.js:245, 206, 487, 244 | S | Removes O(cards×library) per render |
| 13 | Deduplicate resume checkpointing (one mechanism, per-record persistence instead of full-library/state stringify) | app.js:632, 709, 652, 119 | M | Removes 2× full-structure serialization every 5 s of playback |
| 14 | Prune/migrate unbounded `beamtv:remote:<url>` keys | app.js:651, 652, 151 | S | Prevents eventual quota exhaustion poisoning all persistence |
| 15 | Debounce the `modalRoot` MutationObserver / early-return `ensureDialogLabels` for the player; gate `updatePlayerUi` DOM writes on visible chrome | app.js:703, 702, 632 | S | Removes 2 Hz dialog sweeps + hidden-element writes during playback |
| 16 | Region-scope `focusMove`'s candidate query before rect-ing | app.js:682 | M | Cuts per-keypress rect sweeps on dense grids |
| 17 | Skip ambient scene GIFs while a transfer/hash is active; re-encode the ~1 MB scene GIFs | app.js:142, 138; assets | S | Frees CPU during the busiest periods |
| 18 | `updateSourceDevice`: diff before re-rendering on WS advertisements | app.js:314 | S | Stops periodic full renders from phone re-advertisements |

Items 1–4 alone should transform perceived smoothness: they remove the
synchronous megabyte serializations from every keypress, the per-second
full-page rebuilds during transfers, and the post-transfer hash saturation.
Everything else is compounding polish.
