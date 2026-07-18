# Tizen platform audit — BeanHouseTV on Samsung example-tv

Date: 2026-07-16
Scope: `config.xml`, `index.html`, `js/` (platform-facing paths), `css/app.css`,
`tools/`, and the platform evidence base:
`../SAMSUNG_TV_DEVELOPMENT.md`, `../BEANHOUSE_WATCHDOG.md`,
`docs/avplay-capabilities.md`, `docs/final-physical-acceptance.md`, and the
cycle-2..6 robustness docs. Static audit only; no TV, phone, or LAN contact.

Audited tree: local `0.5.15` (config.xml + `appVersion` in `logEvent`).
Installed baseline on the TV is `0.5.3`. Findings apply to the local tree.

## 0. Corrections to the audit premise (read first)

Two assumptions in the audit brief are wrong for this hardware, and both
matter because they change where effort should go:

1. **This is not a Tizen 5.0-era TV.** The physical device is Tizen 9.0
   (2025 QLED, `armv7`), and the TV itself reports web runtime
   **Chromium 120.0.6099.5** (SAMSUNG_TV_DEVELOPMENT.md, "Physical TV and
   network"). `required_version="5.0"` in config.xml is a *minimum* API
   version, not an engine selector. There is no old-Chromium polyfill tax
   here: `fetch`, `AbortController`, Promises, grid/flex,
   `prefers-reduced-motion`, and `scrollIntoView(options)` are all native.
   The app's defensive ES5 style (no arrows, no async/await, feature-detected
   AbortController, try/catch around `scrollIntoView`) costs essentially
   nothing at runtime and would in fact survive a genuinely old engine.
   Conclusion: engine-compat work is a non-issue; do not spend time on it.

2. **`BEANHOUSE_WATCHDOG.md` is not a runtime watchdog.** It is an
   agent-orchestration protocol for the audit/fix development cycles
   (heartbeats between sub-agents, stall escalation). There is **no runtime
   memory/health watchdog on the TV**. The app's runtime protection is the
   bounded-settlement layer (`boundedNativeCallback`, C6R-20), the AVPlay
   prepare/buffer watchdogs (25 s / 15 s, `AVPLAY_PREPARE_TIMEOUT_MS` /
   `AVPLAY_BUFFER_STALL_TIMEOUT_MS`, `js/app.js:63`), and aggressive state
   persistence. That is the correct architecture for this platform; see §4
   for the one instrumentation gap.

## 1. config.xml

Current file (version `0.5.15`) is, frankly, in good shape. Privilege audit
against actual API usage in `js/app.js`:

| Privilege | Used by | Verdict |
|---|---|---|
| `internet` | fetch/WebSocket/WebRTC to desktop and phone | Required |
| `filesystem.read` / `filesystem.write` | `tizen.filesystem` (17 call sites: scans, `.part` FileHandle writes, subtitle cache) | Required |
| `mediastorage` / `externalstorage` | internal `videos` root + USB roots | Required |
| `download` | `tizen.download` / `tizen.DownloadRequest` (system transfer path) | Required |
| `content.read` / `content.write` | `tizen.content` + `tizen.AttributeFilter` (thumbnail generation, index scan) | Required |
| `tv.inputdevice` | `tizen.tvinputdevice.registerKey` (6 media keys) | Required |

**No excessive privileges. No missing privileges.** `tizen.application
.getCurrentApplication().exit()` and `tizen.systeminfo` storage properties need
no privilege. This is cleaner than most shipped TV apps; do not touch it.

Findings, harshest first:

- **CFG-1 (info / deliberate): `required_version="5.0"` vs Tizen 9.0
  device.** Harmless (minimum-version semantics) and correct for the newest
  API actually consumed (Filesystem API 5.0 `FileHandle` for direct-transfer
  v2). Two honest options: leave it (documents the true API floor), or bump
  to `6.0`/`8.0` to match the SDK you actually validate against
  (`avplay-capabilities.md` was assessed from the *tizen-8.0* widlprocxml).
  Do not bump casually — it changes nothing at runtime on this TV and only
  narrows which TVs would accept the widget. Recommendation: leave at 5.0,
  add a comment-equivalent note in PROJECT docs that the engine is
  firmware-fixed (Chromium 120 on this set).

- **CFG-2 (low): missing Samsung launch metadata.** The earlier
  `samsung-tv-basic` experiment carries two lines beamtv dropped:

  ```xml
  <tizen:metadata key="http://samsung.com/tv/metadata/prelaunch.support" value="true"/>
  <tizen:metadata key="http://tizen.org/metadata/app_ui_type/base_screen_resolution" value="extensive"/>
  ```

  `prelaunch.support` lets the Smart Hub pre-instantiate the app for faster
  perceived cold launch; value for a sideloaded personal app is marginal but
  it is free. `base_screen_resolution=extensive` requests native-resolution
  layout instead of the legacy 1280×720-scaled viewport. The physical TV
  already reports the web UI at 1920×1080 (SAMSUNG_TV_DEVELOPMENT.md), so on
  *this* firmware the default is already what you want — but declaring it
  makes the behavior contractual rather than incidental. Add both; verify on
  next deploy that the reported resolution is unchanged.

- **CFG-3 (accepted risk): `<access origin="*" subdomains="true"/>`.**
  Wide-open network ACL. It is genuinely required because the desktop base
  URL is user-editable at runtime (Settings) and the phone source URL is
  advertised dynamically, so you cannot enumerate origins at package time.
  For a personal LAN app this is fine; just be aware every XHR/fetch/WS
  target is authorized, so a malicious library filename/URL in a source
  catalog is only guarded by app-level URL normalization
  (`normalizeDesktopBaseUrl` is solid: scheme/port/credential checks).

- **CFG-4 (correct as-is): `background-support="disable"`.** Right call, and
  the physical capability probe confirmed background web services are
  unsupported on this firmware anyway. The app's whole transfer design
  (delegate persistence to the Tizen Download service, checkpoint everything
  else) exists *because* the widget suspends when hidden. Enabling
  background-support on Samsung retail firmware would not grant a background
  server and would only invite lifecycle ambiguity. Keep disabled.

- **CFG-5 (correct): `hwkey-event="enable"` + keyCode 10009 handling in the
  global `keydown` listener (`js/app.js:701`).** The app never registers a
  `tizenhwkey` listener; on Samsung TV the RETURN key arrives as keyCode
  10009 on `keydown` when `hwkey-event` is enabled, which is exactly what the
  code consumes (modal close → details unwind → sources back → home →
  `confirmExit()`). Verified coherent. `viewmodes="maximized"`,
  `screen-orientation="landscape"`, `install-location="auto"` are all
  standard-correct for TV.

## 2. App lifecycle (visibility, standby, suspension, OOM)

What the code actually does (all in `js/app.js`, lines ~698–712):

- `pagehide` → `lifecycleCheckpoint('pagehide')`: cancels queue countdown,
  clears preparation poll, checkpoints AVPlay position, pauses a resumable
  direct transfer, persists transfer/queue/diagnostic state.
- `visibilitychange` (hidden) → cancels auto-advance, saves resume position,
  **pauses AVPlay if PLAYING**, with structured logging around it.
- `visibilitychange` (visible, not playing) → `recoverSystemDownload()`,
  `reconcileLibrary()`, `readStorage()`; separately resumes preparation
  polling.
- `orderlyShutdown()` → full teardown: every timer cleared, all generation
  counters bumped (so late callbacks lose authority), socket handlers
  detached, then `tizen.application.getCurrentApplication().exit()` after
  150 ms with a `window.close()` fallback.

This is genuinely strong — better than the Samsung sample apps. Because
`background-support` is disabled, the runtime *suspends* the widget when
hidden (timers freeze, WS dies), and every one of those suspension edges is
checkpointed first. OOM-kill recovery is equivalently covered: library,
playback queue, transfer queue/history, scan checkpoints, direct-transfer
`.part` receipts, and the diagnostics queue are all persisted and normalized
on startup (C2R-01), so an LMK kill costs at most 5 s of resume position
(`resumeCheckpointTimer` interval) and nothing else.

Findings:

- **LC-1 (high, the one real platform gap): no `webapis.avplay.suspend()` /
  `restore()` on visibility transitions.** The code pauses AVPlay on hide and
  does nothing on show. Samsung's AVPlay contract for multitasking is that
  the app should call `suspend()` when going background and `restore()` on
  return; on suspension the platform can force-release the media pipeline
  underneath you, after which the paused player object is a zombie —
  `play()` fails or renders black. Today the failure is *bounded* (attempt
  IDs + watchdogs surface it as a retryable playback error, C6R-16), but the
  user experience after "TV button, then back" is a 15–25 s watchdog wait or
  a Retry press instead of seamless resume. Fix: on hidden-while-playing,
  call `webapis.avplay.suspend()` (it internally pauses and parks the
  pipeline); on visible-while-`playerItem` present, call
  `webapis.avplay.restore()` (optionally with the URL/time overload) inside
  the existing attempt-scoped guards, falling back to the current full
  reopen-from-checkpoint path if `restore()` throws. This is the single
  biggest robustness improvement available for the pending
  "standby/app-switch" acceptance item (final-physical-acceptance.md,
  evidence boundary).

- **LC-2 (medium): unconditional full library rescan on every
  foreground return.** The visible branch calls `reconcileLibrary()` every
  time the app is un-hidden. `reconcileLibrary` is checkpointed, bounded and
  cancelable (C6R-02) — but it still re-walks internal storage (and every
  USB root, recursively) after *any* app switch, even a 3-second hop to check
  a notification. On the target "large real library / >10,000 entries"
  scenario that the acceptance matrix explicitly defers, this re-scan will be
  the dominant foreground-return cost and will contend with resumed playback
  UI. Fix: gate on staleness — skip if the last completed scan is under
  N minutes old and no `storagechange` event arrived while hidden (the
  storage-change listener already exists; make it set a dirty flag).

- **LC-3 (low): hidden-but-not-suspended timer load is acceptable.** Between
  `visibilitychange` and actual runtime suspension (and in ambient/art-mode
  edge states where suspension may not occur), the app keeps
  `logFlushInterval` (10 s), `transferStallTimer` (5 s), and
  `resumeCheckpointTimer` (5 s) running. All three are cheap and all three
  are cleared in `orderlyShutdown`. No action needed; noted so nobody "fixes"
  it into a bug — the transfer stall timer legitimately must run while a
  system download proceeds in background.

- **LC-4 (info): TV-off is not app-off.** On this panel, "power off" from the
  remote is standby; the widget is suspended or killed at firmware
  discretion. The recovery path (`recoverSystemDownload()` re-attaching the
  Download API listener by persisted `downloadId`) is the correct and only
  supported pattern. Already implemented; the standby fault-injection run in
  the acceptance plan (item 9) is what will actually prove it.

## 3. Input: keys, repeat, latency

- **IN-1 (high, cheapest big win in the file): key handling is fast; the
  *logging* attached to it is not.** Every D-pad press runs `focusMove()` →
  `logEvent('INFO','navigation','focus_moved',…)`, and every *suppressed*
  repeat ALSO logs `key_repeat_suppressed` (`repeatedRemoteKey`,
  `js/app.js:683`). `logEvent` (`js/app.js:90`) pushes into `logQueue` and
  then **synchronously re-serializes the entire queue — up to 2,000
  structured envelopes, plausibly 0.5–1 MB of JSON — into localStorage on
  every single event** (`safeStoreJson('beamtv:diagnostics', logQueue,
  true)`). On a TV-grade ARM core, that is milliseconds of main-thread
  stringify + synchronous storage I/O *per remote key press*, precisely on
  the interaction path where latency is felt. This violates the owner's own
  `debug-logging-gated` rule in spirit: the logging is exhaustive but not
  cheap. Fixes, in order of value:
  1. Debounce persistence: mark the queue dirty and persist at most every
     2–5 s (and immediately on WARN/ERROR and in `lifecycleCheckpoint` /
     `orderlyShutdown`). Crash-loss window is smaller than the existing 10 s
     upload interval, so nothing is really lost.
  2. Demote or sample `focus_moved` / `key_repeat_suppressed` to a
     DEBUG-gated level that defaults off on-device (they are the two
     highest-frequency events in the app and have near-zero triage value
     compared with `focus_blocked`).
  3. If per-event durability is ever truly needed, persist only the appended
     event under a rotating key, not the whole queue.

- **IN-2 (medium): blanket key-repeat suppression caps navigation speed.**
  `repeatedRemoteKey` swallows `event.repeat` entirely and additionally any
  same-key press within 300 ms. Holding the D-pad therefore moves focus ~3
  times per second maximum, and a fast human double-tap of the same direction
  (<300 ms is easy) eats the second press. On 48-item library pages this
  makes long traversal feel sluggish and occasionally "deaf". The intent
  (defeat Samsung's aggressive hardware auto-repeat flooding a re-rendering
  UI) is right; the tuning is blunt. Fix: accept held-key repeats at a
  metered rate (e.g., allow one repeat every ~150 ms once `event.repeat` is
  true, or accelerate 250→100 ms the longer the hold — the app already does
  exactly this pattern for in-player accelerated seeking), and drop the
  300 ms window for non-repeat presses to ~120 ms.

- **IN-3 (good): `tizen.tvinputdevice.registerKey` registers only the six
  media keys actually consumed (`MediaPlayPause/Play/Pause/Stop/Rewind/
  FastForward`), each in try/catch.** Registering only what you use is
  correct hygiene — every registered key is stolen from the system UI.
  Arrow/Enter/Return need no registration. One nit: `MediaPlayPause` is not a
  distinct physical key on all Samsung remotes and registration may throw on
  some firmware — already handled by the per-key try/catch. No change.

- **IN-4 (good, keep custom): `spatial-navigation.js` vs platform
  navigation.** Chromium 120 has no enabled built-in spatial navigation, and
  Samsung's legacy `caph`/jQuery-nav libraries are heavyweight and abandoned.
  The custom selector is 47 lines, region-aware (sidebar/content/modal/
  player), does one `querySelectorAll` + one rect pass per press, and prefers
  gap-aligned candidates. At this app's control counts (~≤120 per view, it
  even slices at 120) a single forced-layout rect pass per keypress is
  nothing. This is the right approach; the only thing slowing keys down today
  is IN-1.

## 4. Memory footprint

Realistic composition on-device, worst first:

- **MEM-1 (medium-high): localStorage as the database, and its 5–10 MB
  quota.** Persisted keys include the library index (per-item ~15 string
  fields; a 10,000-entry library ≈ 4–6 MB alone), 2,000 diagnostic envelopes
  (~0.5–1 MB), playback queue + history, transfer queue/history/receipts,
  remote recents (100), subtitle cache metadata, per-title playback prefs.
  The quota-failure path is honest (`safeStoreJson` toasts "storage is full",
  C2R-01 normalizes corrupt state), but *honest failure is still failure*:
  at large-library scale the library write and the diagnostics write will
  start fighting for the same quota, and whichever loses silently stops
  persisting. Recommendations: (a) reduce the diagnostics reservation
  (2,000 → 500 events persisted is plenty given a 10 s upload cadence);
  (b) for the >10 k-entry future, move the library index to a JSON file under
  `wgt-private` via the existing `tizen.filesystem` plumbing (writes measured
  at ~3.9 MiB/s there — one 5 MB index write is ~1.3 s, so keep it
  debounced/incremental); localStorage then holds only hot state.

- **MEM-2 (medium): animated GIF ambient scenes.** Assets are 480×220 GIFs:
  playfight (39 frames, 963 KB), red-dot (39, 874 KB), wake (22), settle (15),
  plus per-cat sleep/zzz loops. Decoded, 480×220×4 B×39 ≈ 16 MB *per hero
  GIF* in Chromium's image cache while animating, and GIF re-decode +
  full-area raster runs continuously on the Home compositor. The mitigations
  already present are real: `prefers-reduced-motion` `<picture>` PNG
  fallbacks, an ambient director with cleanup
  (`destroyAmbient`/`ambientImageCleanup`), scene swapping, and the 2 MB
  master PNG is stripped from the package by `tools/stage-tv-build.sh`.
  Remaining recommendations: (a) re-encode the four hero GIFs as **animated
  WebP** — Chromium 120 decodes it natively, typically 40–60 % smaller and a
  cheaper decode loop; keep the PNG reduced-motion path unchanged;
  (b) confirm the director actually swaps `src` to the static PNG (not just
  `visibility:hidden`) for non-active scenes — a hidden animated GIF that is
  still attached with its animated `src` keeps decoding in some Chromium
  raster paths. Do NOT switch to `<video>` loops: HTML5 video shares the
  single hardware media pipeline that AVPlay owns and will fight playback.

- **MEM-3 (low): JS/CSS parse footprint is fine.** `js/app.js` is a 373 KB
  single-file monolith (713 physical lines, ~520 chars/line); with satellite
  modules and CSS the code payload is ~430 KB. On Chromium 120 that parses in
  low tens of milliseconds once at launch and is irrelevant afterward. The
  monolith hurts maintainability, not the TV.

- **MEM-4 (low): full-`innerHTML` route rendering is the right trade.**
  `render()` rebuilds the page per route; 48-item pages with serialized,
  visible-only thumbnail generation (`queueVisibleThumbnails`,
  `thumbnailBusy` one-at-a-time) keep DOM and image memory bounded. The 5 s
  `transferStallTimer` re-render of the transfers route is only while that
  route is visible. No action.

- **MEM-5 (info): add the missing runtime memory telemetry.** Since there is
  no runtime watchdog (see §0.2), add one DEBUG-gated periodic event (e.g.,
  every 60 s) recording `performance.memory.usedJSHeapSize` (available on
  this Chromium) plus library/queue/log counts. When the eventual
  large-library or OOM incident happens, the combined NDJSON will then show
  the slope instead of just the corpse.

- **MEM-6 (good): repo hygiene vs package hygiene is already solved.**
  `tmp/` (20 MB), `visual/` (6.7 MB), `webUnitTest/`, `docs/` never ship:
  `stage-tv-build.sh` whitelists config/icon/index/css/js/assets and deletes
  the master PNG; `verify-tv-package.sh` hard-fails the `.wgt` on any dev
  artifact and asserts required files. The accepted 0.5.3 WGT was 3.97 MB,
  consistent with assets + code only. Keep both scripts mandatory (§7).

## 5. Engine (Chromium 120) — feature usage check

Grepped feature inventory of `js/app.js` + modules: no arrow functions, no
async/await, no optional chaining, no ResizeObserver/IntersectionObserver;
uses `fetch` (wrapped in `fetchWithTimeout` with feature-detected
AbortController), one `XMLHttpRequest`, `MutationObserver` (dialog labeling),
`scrollIntoView({block:'nearest'})` in try/catch, `<picture>` +
`prefers-reduced-motion`, CSS grid/flex/custom properties.

- **EN-1: nothing silently degrades on this TV.** Every modern API used is
  native in Chromium 120; every API that would be missing on a genuinely old
  engine is feature-detected or try/caught. The code would even run on a
  Tizen 4/5-era Chromium 56–69 set with graceful loss (no AbortController →
  timeout-only settle). There is no polyfill layer to remove and no slow
  transpiled construct in hot paths. **No work warranted here.**

- **EN-2 (low): CSS raster costs are mostly one-time.** The two full-screen
  ambient blobs use `filter:blur(135px)` at 0.2 opacity — brutal per-raster,
  but they are static (no animation/transform), so Chromium rasters them once
  into a cached layer; the cost is at launch and on viewport-scale
  invalidations only. `backdrop-filter:blur(8px)` exists only on the modal
  backdrop (live blur while a modal is open — acceptable, modals are static
  scenes). 53 `box-shadow`s are static decoration. The two infinite
  `@keyframes` (spinner, pulse) animate `transform`/`opacity` on tiny
  elements — compositor-friendly. If Home ever feels janky on-device,
  measure before touching: the GIFs (MEM-2) and key-press logging (IN-1) are
  far ahead of CSS in the suspect queue.

## 6. Networking on the TV

- **NET-1 (medium): WebSocket reconnect is a fixed 2.5 s hammer with no
  backoff.** `connectSignal()` (`js/app.js:532–538`) schedules retry at a
  constant 2,500 ms on both connect-failure and close, forever, with no
  jitter and no ceiling. When the desktop service is down (or the TV is on a
  different network), that is a connection attempt + status flip + one or two
  structured log events every 2.5 s — and each failed-connect ERROR event
  triggers `flushLogs()` toward the same dead host with a 15 s fetch timeout.
  The Android companion already implements bounded exponential backoff with
  jitter and post-stability reset; mirror it on the TV (2.5 s → ×2 → cap 30 s,
  reset on a connection that survives >30 s). Generation guards
  (`signalGeneration`) already make this safe to change. Note the
  suspend/resume interaction is already correct: on foreground return the
  dead socket's `onclose` fires and reschedules — no separate resume hook
  needed once backoff resets on visibility.

- **NET-2 (good): connection-pool discipline is already right.** All media
  and API traffic targets one desktop origin (keep-alive reuse) plus at most
  one phone origin; Chromium's 6-per-host limit is never approached because
  thumbnail generation is strictly serial and catalog fetches are
  generation-guarded single-flight. AVPlay's HTTP streaming runs in the
  native pipeline, outside the browser socket pool — deliberate and correct.

- **NET-3 (good): every network path has a settlement owner.**
  `fetchWithTimeout` everywhere (with label + AbortController), the
  diagnostic collector has retry health-state with dedup/rate limits and no
  self-logging loop, and C6R-20's `boundedNativeCallback` closed the last
  unbounded native waits. This is the strongest part of the codebase.

- **NET-4 (info): ws/wss in standby is a non-problem by design.** The socket
  dies at suspension; state needed to survive it (device roster cache with
  offline marking, transfer status persistence) is already persisted. The
  `markAllSourceDevicesOffline()` call on close keeps the Devices screen
  honest after resume.

## 7. Deployment loop

Current documented loop (SAMSUNG_TV_DEVELOPMENT.md): `sdb connect
192.0.2.10:26101` → `tizen build-web -- .` **on the repo root** →
`tizen package -t wgt -s LocalSigningProfile` → copy to space-free
filename → `tizen install` → `tizen run`.

- **DEP-1 (medium): the documented build path bypasses the staging guard.**
  `tizen build-web -- .` on the project root will happily sweep `tmp/`
  (20 MB), `visual/` (6.7 MB), `docs/`, and `webUnitTest/` into
  `.buildResult` unless the packager's excludes happen to save you;
  `tools/stage-tv-build.sh` exists precisely to prevent this but the
  reference commands do not use it. The only backstop is remembering to run
  `verify-tv-package.sh` afterward. Fix: one `tools/deploy-tv.sh` that does
  stage → `tizen build-web`/`package` **inside the stage dir** → rename to
  space-free filename (the space bug is already documented: TV-side install
  does not quote the package path) → `verify-tv-package.sh` (mandatory,
  fail-closed) → print version from config.xml + SHA-256 → then, only behind
  an explicit `--install` flag (respecting the standing
  ask-before-device-work boundary), `sdb connect` + `tizen install` +
  `tizen run`. A widget that fails verify must never reach `install`.

- **DEP-2 (high value for this audit's follow-ups): use the Web Inspector.
  ** Developer mode is on and SDB reaches the TV. `sdb -s 192.0.2.10:26101
  shell 0 debug uyFx2sjYOv.BeanHouseTV` (or `tizen run -p … --debug` depending on
  CLI version) launches the app with a remote DevTools port even on retail
  firmware where the interactive shell is disabled — the `shell 0 …`
  app-control channel is distinct from the disabled interactive shell.
  That gives real heap snapshots, the Performance panel for key-press
  latency (IN-1/IN-2 before/after), and live confirmation of MEM-2 image
  memory — converting most of this document from static analysis into
  measured fact. If firmware refuses the debug channel, that is itself worth
  recording in SAMSUNG_TV_DEVELOPMENT.md's production-firmware limits list.

- **DEP-3 (low): version/artifact discipline.** Local tree is `0.5.15`; the
  TV runs `0.5.3`; `logEvent` hardcodes `appVersion:'0.5.15'` separately from
  config.xml. Have deploy-tv.sh read the version from config.xml and fail if
  the JS constant disagrees (or generate the constant at stage time), and
  append the printed SHA-256 to a small deploy log — the project already
  tracks artifact hashes by hand in three documents; automate it.

- **DEP-4 (info): install-permit.** `tizen install-permit -s …` is in the
  reference flow; it only needs re-running when the certificate profile
  changes. Keep `LocalSigningProfile` and its DUID-bound distributor
  cert backed up exactly as the doc says — the distributor p12 *is* the TV
  authorization; regenerating it is the single most expensive avoidable
  mistake available in this project.

## 8. Ranked fixes

Priority = user-visible impact on smoothness/robustness ÷ effort.

| # | Finding | Fix | Effort | Impact |
|---|---|---|---|---|
| 1 | IN-1: full-queue localStorage serialization on every log event, on the key-press path | Debounce diagnostics persistence (2–5 s + on WARN/ERROR + lifecycle edges); demote/sample `focus_moved` and `key_repeat_suppressed` to DEBUG-off-by-default | Small | Removes ms-scale synchronous work from every remote press; directly serves the debug-logging-gated rule |
| 2 | LC-1: no `avplay.suspend()/restore()` across visibility | Add suspend on hidden-while-playing, restore on visible, inside existing attempt guards, with current reopen path as fallback | Small-medium | Seamless playback across app-switch/standby instead of watchdog-then-Retry; de-risks pending standby acceptance |
| 3 | IN-2: blanket 300 ms key-repeat suppression | Metered held-key repeat (~150 ms, optionally accelerating) + shorter same-key window (~120 ms) for discrete presses | Small | Long-list navigation stops feeling capped and "deaf" |
| 4 | NET-1: fixed 2.5 s WS reconnect, no backoff | Exponential backoff with jitter, cap 30 s, reset after stable connection (mirror Android) | Small | Kills the down-desktop hammer loop + its ERROR-log/flush amplification |
| 5 | DEP-1: documented build bypasses staging/verify | Single `tools/deploy-tv.sh`: stage → build → package → verify (fail-closed) → hash/version print → gated install/run | Small | Makes the prohibited-artifact and space-in-filename mistakes structurally impossible |
| 6 | LC-2: full rescan on every foreground return | Staleness gate: skip `reconcileLibrary()` if last scan < N min and no storagechange while hidden | Small | Removes the dominant foreground-return cost at large library scale |
| 7 | MEM-1: localStorage quota pressure at scale | Persisted diagnostics 2000→500 now; plan library index move to `wgt-private` file before the >10 k-entry milestone | Small now / medium later | Prevents the library-vs-diagnostics quota fight |
| 8 | MEM-2: animated-GIF decode/raster on Home | Re-encode 4 hero GIFs as animated WebP; verify inactive scenes swap to static `src` | Small-medium | Cuts Home's steady-state raster + ~tens of MB of decoded-image cache |
| 9 | CFG-2: missing `prelaunch.support` / `base_screen_resolution` metadata | Add both `tizen:metadata` lines; confirm reported resolution unchanged on next deploy | Trivial | Contractual 1080p layout + marginally faster launch |
| 10 | MEM-5: no runtime memory telemetry | DEBUG-gated 60 s `performance.memory` + collection-size event | Trivial | Turns a future OOM from a mystery into a slope |
| 11 | DEP-2: unused Web Inspector channel | Try `sdb shell 0 debug uyFx2sjYOv.BeanHouseTV`; record result either way | Trivial | Enables measured (not inferred) perf work for items 1–3, 8 |

Explicit non-findings, so they are not "fixed" into regressions: the privilege
set (exact), `background-support=disable` (platform-correct), ES5 style on
Chromium 120 (free), the custom spatial navigator (right tool), the
bounded-settlement/watchdog architecture (best-in-class for this platform),
and the staging/verify scripts themselves (keep them mandatory).
