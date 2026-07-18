# BeanHouse TV TV-smoothness — synthesized plan (from 6 expert audits, 2026-07-16)

Source findings files (full reasoning + code excerpts):
- `js-runtime.md` — TV app main-thread cost, timers, DOM churn, memory, startup
- `rendering.md` — CSS/compositor, animations, paint cost on the TV GPU
- `video-pipeline.md` — AVPlay playback, transfers, hashing, sender prepare pipeline
- `tizen-platform.md` — config.xml, lifecycle, input, memory limits, deploy loop
- `sender-protocol.md` — full protocol map, Node backend, reconnect/standby
- `android-sender.md` — the APK, including the focus-stealing nuisance

Good context up front: the TV is Tizen 9.0 / Chromium 120 (modern engine, Workers
available), config.xml privileges are exact, the pipeline architecture
(direct-play-first, HTTP Range, WS push, bounded queues, generation guards) is
fundamentally right. The problems are concentrated per-event taxes, not design.

## The one-paragraph diagnosis

Every remote press pays a synchronous `JSON.stringify` of the entire 2,000-event
diagnostics queue to localStorage (30-200 ms each, and the app logs focus moves AND
suppressed key repeats), download/scan/storage progress callbacks trigger full-page
`innerHTML` rebuilds several times per second, and after every completed transfer a
hand-rolled JS SHA-256 that allocates a typed array per 64 bytes saturates the main
thread for minutes. Around that: a fixed 2.5 s no-backoff WebSocket reconnect loop
that pulls a 16 MiB speed test on every success, a sender that does synchronous disk
writes per log event on the same event loop that streams `/media` to AVPlay, and
Node's 5 s keep-alive closing sockets between seek bursts. The idle Home screen
additionally runs six CPU-decoded animated GIFs inside `drop-shadow` filters.

## Cross-validated findings (independently found by 2+ auditors)

| Finding | Auditors |
|---|---|
| `logEvent` re-serializes the whole 2,000-event queue to localStorage per event, incl. `focus_moved` per D-pad press and `key_repeat_suppressed` per held key (app.js:90, 682, 683) | js-runtime, video-pipeline, tizen, rendering |
| Full-page `render()`/innerHTML rebuilds from progress callbacks: download onprogress, per-file storage ops, scan ticks, WS source re-advertisements (app.js:386, 323, 396, 314) | rendering, js-runtime |
| Pure-JS SHA-256: fresh Uint32Array per 64-byte block (media-parity.js:32) + post-transfer full-file re-read hash on main thread (app.js:359, 578) — minutes of mush after each transfer | js-runtime, video-pipeline |
| Fixed 2.5 s WS reconnect, no backoff/jitter/hidden-gate + 16 MiB speed test on every socket open incl. wake-from-standby (app.js:533-540, 537, 348) | js-runtime, sender-protocol, tizen |
| Double resume checkpointing: full-library stringify every 5 s of playback via two independent mechanisms (app.js:632, 709, 652) | js-runtime, video-pipeline |
| `updatePlayerUi` does DOM/style work every 500 ms even while player chrome is hidden; permanent gradient/vignette composited over the video plane (app.js:632/640; css/app.css:171-188) | rendering, video-pipeline |
| Ambient-cat animated GIFs (up to ~1 MB) CPU-decoded inside `filter: drop-shadow` containers on Home (css/app.css:458-476; app.js:124-142) | rendering, js-runtime, tizen |
| Sender: synchronous `statSync`+`appendFileSync` per log event, with an event per request and per WS message, on the event loop streaming `/media` (server.js:42-52) | sender-protocol, (video-pipeline corroborates prepare-side) |

## Ranked plan

### Phase 0 — measurement + deploy safety (do first, trivial)
1. **Try the Web Inspector channel**: `sdb -s 192.0.2.10:26101 shell 0 debug uyFx2sjYOv.BeanHouseTV` — turns the rest of this plan into measured work (before/after key-press latency, heap). Record the result either way.
2. **`tools/deploy-tv.sh`**: stage → build inside stage dir → package → `verify-tv-package.sh` fail-closed → version+SHA print → gated `--install`. The documented loop currently bypasses the staging guard and can sweep 27 MB of tmp/visual/docs into the WGT.

### Phase 1 — TV app main-thread taxes (the "mushy D-pad" fix)
3. **Batch diagnostics persistence** (app.js:90): persist on the existing 10 s flush interval + pagehide/shutdown + ERROR only. Never stringify the queue per event.
4. **Delete hot-path INFO logs**: `focus_moved`, `key_repeat_suppressed`, per-seek pair, per-poll `job_progress`, per-reconnect-attempt (or DEBUG-gate them; the repo convention is debug-gated exhaustive logging).
5. **Patch-in-place instead of full render()** for transfer progress, scan ticks, storage ops, source re-advertisements — reuse the app's own `paintPreparationProgress` pattern. Delete the duplicate `brandify(page)` in render().
6. **Fix SHA-256**: hoist the Uint32Array to the instance (one line, order-of-magnitude), hash v2 transfers incrementally during receive (bytes are already in hand per chunk), and/or move hashing to a Web Worker (Chromium 120 supports it; media-parity.js is dependency-free UMD).
7. **Startup**: defer the 2,000-event re-envelope pass past first paint; delay the boot library scan 3-5 s; checkpoint the scan every N directories with a dirty flag instead of 3 full-structure writes per directory.

### Phase 2 — TV network behavior
8. **Reconnect backoff** with jitter (750 ms → 10-15 s cap, reset on stable), skip while hidden, log transitions only — mirror the Android sender's policy.
9. **Speed test once per session / on demand**, never during playback or transfers (currently 16 MiB per socket open, incl. every wake).
10. **`flushLogs` honors its own `retryAt` backoff** and pauses while hidden (currently a 10 s retry storm when the collector is down).
11. **Prepare status pushed over the existing WS** (sender emits `prepare-status` on state change + 2-5 s progress throttle); demote the 1 Hz HTTP poll to recovery-only. Also removes false poll-failure aborts during desktop restarts.
12. **Throttle `transfer-status` to 1/s** on the TV; persist transfer checkpoint at 5 s, not per callback.

### Phase 3 — sender backend (desktop)
13. **Async batched log sink** (server.js:42-48): one append write-stream, in-memory rotation counter, 25-50 ms flush. The current sync-write-per-event is the top backend threat to `/media` streaming smoothness.
14. **`server.keepAliveTimeout = 65000; headersTimeout = 70000`** — two lines; stops socket churn between AVPlay seek bursts.
15. **Async TTL-cached `sourceAvailability`** with a 500 ms race timeout — a sleeping disk/dead mount currently freezes the whole server mid-stream.
16. **Thumbnail flow**: queue ≥ page size (64), TV stops cache-busting retries + lazy-loads near focus, ETag from the existing cacheKey. Kills the 60-poster 503 storm.
17. **`/api/browse`**: one readdir shared per page, SRT validation deferred to `/subtitle` time, index-cursor search, short-TTL caching for back-paging.
18. **`nice`/`ionice` (or thread-cap) ffmpeg transcodes** so prepares can't starve live streams; skip re-hash+re-probe of cached prepared files when size/mtime unchanged; copy compliant audio instead of forced re-encode.

### Phase 4 — rendering + playback polish
19. **Gate `updatePlayerUi` on visible chrome**; cache element refs; progress bar via `transform: scaleX`; move the permanent vignette into `.player-controls` so hidden chrome = transparent plane over video.
20. **Defang the ambient cats**: drop the `drop-shadow` filters around animating GIFs, static PNG + animated zzz for sleep scenes, re-encode the ~1 MB scene GIFs (or animated WebP), park scenes while any transfer/hash is active.
21. **Replace ambient blur blobs/grain/body gradients with one baked background image**; delete `backdrop-filter: blur(8px)` on modal backdrop; flatten Library-route surfaces (solid fills, ≤40 px shadows).
22. **Focus styles repaint-only**: remove focus `scale`/`translateX` transforms outside the player; adopt the player's outline+halo pattern everywhere. Scope `aria-live` off `#page`.
23. **Single resume-checkpoint mechanism** writing a small per-item positions map (not `saveLibrary()`); drop `saveLibrary`'s per-call source recompute.
24. **`avplay.suspend()/restore()` across visibility** (currently missing — playback dies to the watchdog instead of resuming seamlessly).
25. **Input feel**: metered held-key repeat (~150 ms, was blanket 300 ms suppression); coalesce media-key seeks into one `seekTo` after ~280 ms key silence; region-scope `focusMove`'s candidate query.

### Phase 5 — hygiene + cross-cutting
26. Prune legacy unbounded `beamtv:remote:<url>` localStorage keys (only unbounded store); diagnostics queue cap 2000 → 500; DEBUG-gated 60 s memory telemetry.
27. Sender: TTL for immortal offline `sourceDevices`; startup sweep of orphan partials/registry-less prep files; static `public/` served with stream+ETag (2 MB cat PNG per page load today).
28. **Android sender (the focus-stealing nuisance)**: remove the crash-rethrow loop in `promoteForeground` (TransferService.java:121, START_STICKY restart cycling), stop cancel/re-post notification flapping (use notify-in-place), move service-create I/O off main, timeout the wake locks. Full list in android-sender.md.
29. **Protocol contract doc + shared golden fixtures** (message cadences, backoff tables, range semantics, compatibility decisions) consumed by TV/browser/Android test suites — three hand-maintained implementations exist today.

## Do-not-regress list
Serial thumbnail pump (40 ms spacing, visible-only); generation guards everywhere;
ambient system's hidden/playing/reduced-motion parking; bounded stores with LRU
eviction; `orderlyShutdown` cleanup; sender's ffmpeg lifecycle (SIGTERM→SIGKILL,
atomic registry, partial cleanup); correct Range/416 on both ends; `prefers-reduced-motion`
global kill; the custom spatial navigator; config.xml privilege exactness;
staging/verify scripts (make them mandatory, never bypass).

## Expected outcome
Phase 1 alone converts "mushy D-pad" into snappy: it removes megabyte-scale
synchronous serialization from every keypress, per-second full-page rebuilds, and
post-transfer minutes of hash saturation. Phase 2+3 stop the TV and sender from
sabotaging their own streams (16 MiB bursts, sync log stalls, keep-alive churn).
Phase 4 is the visible-polish layer; Phase 5 prevents slow degradation.
