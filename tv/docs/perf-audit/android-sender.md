# Android sender (House Courier / com.beamtv.sender) — performance and behavior audit

Auditor scope: `${WORKSPACE}/beamtv-android` at commit
`59da849` ("feat: make transfer service lifecycle state-driven"), version 0.6.4 / versionCode 19.
Context read: `../SAMSUNG_TV_DEVELOPMENT.md`, `../BEANHOUSE_FINAL_AUDIT.md`.

Important baseline fact from the system docs: the phone (Samsung example-phone, S24 Ultra,
Android 14/15-era OneUI) still runs the physically verified **0.5.7** build (versionCode 12,
targetSdk 28). The **0.6.4** code audited here is built but **not installed**. The repo's git
history begins at the 0.6.4 baseline, so 0.5.7's exact source is not auditable here. Findings
below therefore separate (a) what this code demonstrably does, from (b) what must be verified
on-device against the installed build.

Overall verdict: the app contains no explicit focus-steal API call — no `startActivity()` outside
user-initiated pickers, no `FLAG_ACTIVITY_NEW_TASK`, no `setFullScreenIntent`, no broadcast
receivers, no exported components beyond the launcher activity. The "repeatedly steals
foreground" nuisance recorded in CodexSync's PROJECT_NOTES is real, so it is being produced
*indirectly*. This codebase supplies three fully-plausible indirect mechanisms, all rooted in one
architectural decision: **the service runs as a sticky foreground service forever whenever a
library folder is shared** (the cat-cam use case), and it churns notifications, crashes, and
service restarts while backgrounded. Details and a verification plan are in section 1.

---

## 1. P0 — The focus-stealing bug

### 1.1 What is ruled out

- `grep` across `src/` and `res/` finds `startActivity` only in `MainActivity` click handlers
  (`startActivityForResult` for `ACTION_OPEN_DOCUMENT`/`_TREE`/`ACTION_CREATE_DOCUMENT`,
  `MainActivity.java:143,146,148`). Nothing launches an activity from the service, a callback,
  or a background thread.
- No `fullScreenIntent`, no `USE_FULL_SCREEN_INTENT` permission, no `SYSTEM_ALERT_WINDOW`.
- Manifest (`AndroidManifest.xml:11`) uses `launchMode="singleTop"` — sane. No `singleInstance`
  / `taskAffinity` games. The only PendingIntents targeting the activity are notification
  `contentIntent`s (`TransferService.java:104,116`), which require a user tap.

So the app cannot programmatically bring `MainActivity` forward. The foreground steals are
coming from **system UI drawn on the app's behalf**: crash/ANR dialogs and heads-up
notification banners. Both are triggered repeatedly by this code while the app is backgrounded.

### 1.2 Mechanism A — crash-restart loop from background foreground-promotion (current code, targetSdk 36 parity build)

`reconcileServiceLifecycle()` (`TransferService.java:122`) runs on **every** status change,
network route change, source-health flip (every 30 s, `TransferService.java:53,548`), signaling
reconnect, and TV browse event — including while the app has been backgrounded for hours.
When the decision is foreground-worthy it calls `promoteForeground()`:

- `TransferService.java:121`: on API ≥ 34 it invokes `startForeground(int, Notification, int)`
  **via reflection** with type `0x40000000` (specialUse). Any failure — including
  `ForegroundServiceStartNotAllowedException`, which Android 12+ throws for targetSdk ≥ 31 apps
  attempting FGS entry from the background — surfaces as `InvocationTargetException`, is caught
  by `catch(Exception error)`, and is **deliberately rethrown as
  `IllegalStateException("Android 14+ typed foreground promotion failed")` on the main thread**.
  That is an unhandled crash by design.
- On API 31–33 the plain `startForeground(42, foreground)` path is not wrapped in any try/catch
  at the call site (`reconcileServiceLifecycle` only guards the `startService` call), so
  `ForegroundServiceStartNotAllowedException` propagates and kills the process the same way.
- The service returns `START_STICKY` whenever the decision is foreground
  (`TransferService.java:616`, `ServiceStartupPolicy.java:11`), and `Reason.SHARED_LIBRARY`
  is true **whenever a folder is shared** (`ServiceStartupPolicy.java:21`), which is persisted
  across restarts (`restoreSourceTree`, `TransferService.java:547`). So: crash → system restarts
  service → `onCreate` → `reconcileServiceLifecycle("state_restored")` → promote again → if the
  restart exemption window has lapsed, crash again. Each crash pops Samsung's
  "BeanHouse TV keeps stopping" dialog **over whatever app is in the foreground** — exactly
  "repeatedly steals foreground."

This is the smoking gun for the 0.6.4/parity build (the Gradle `LegacyManifestShapeTask`
rewrites targetSdk 28 → 36, `app/build.gradle.kts:40-70`, which activates the Android 12+ FGS
background-start restriction). Note the system docs record that **0.5.6 already shipped a
`BackgroundServiceStartNotAllowedException` startup regression** — this app has a proven track
record of crashing at exactly this lifecycle boundary.

Fix: never rethrow from `promoteForeground`. Catch `ForegroundServiceStartNotAllowedException`
(and the reflective wrapper), log, set a "promotion pending" flag, and retry promotion the next
time the app is genuinely foreground (activity `onResume` → service call). Drop the reflection
entirely (see 4.5) and declare `foregroundServiceType` in the real manifest, not via string
surgery.

### 1.3 Mechanism B — heads-up notification storm from per-request notification flapping

This one applies to the **installed 0.5.7** behavior too (targetSdk 28 is exempt from the FGS
background restriction, so Mechanism A cannot explain the nuisance on the installed build —
this one can, if 0.5.x shares the serving design, which the parity docs say it does).

- `beginServing()` posts notification **ID 43** ("Mushu opened the phone library") on every
  source serve start and `endServing()` **cancels it** when the concurrent count hits zero
  (`TransferService.java:565-566`). The phone's HTTP server is `Connection: close` per request
  (`writeMediaHeaders`, `TransferService.java:552`), and a TV video player fetches media as a
  long series of discrete range requests. Net effect while someone watches the cat-cam: ID 43 is
  **cancelled and re-posted once per HTTP range request**. `setOnlyAlertOnce(true)`
  (`TransferService.java:116`) is useless here — it suppresses alerts only for *updates* to a
  live notification; a cancel-then-post is a fresh notification and alerts every time.
- Terminal transfer failures post ID 42 with `alertTerminal=true` and `CATEGORY_ERROR`
  (`publishStatusFeedback`, `TransferService.java:125`; `shouldAlertTerminal`,
  `TransferService.java:126`). And terminal failures are *frequent in the background*, because
  `handleNetworkRouteChange` **cancels any active transfer on any route change**
  (`invalidateOriginalTransferRoute`, `TransferService.java:142`) — on a phone that hops between
  Wi-Fi and the Tailscale interface, that's a recurring "Failed • phone network route changed"
  alert with no user in the app.
- The channel is created once with importance 2 (LOW) (`createChannel`,
  `TransferService.java:101`) — but **channel importance persists from the first install**. If
  any earlier 0.5.x created `beamtv_transfer` at DEFAULT/HIGH importance (or the user/system
  raised it), every one of these re-posts renders as a **heads-up banner sliding over the
  current app and grabbing swipe/tap focus**. On OneUI that is visually indistinguishable from
  "the app stole foreground."

Fix: (1) never cancel/re-post ID 43 per request — debounce it: post when `activeSourceServes`
goes 0→1 and cancel only after N seconds of continuous idle (a `handler.postDelayed` grace
timer); (2) rate-limit terminal alert notifications; (3) don't cancel a transfer on route
change while backgrounded — mark it stale and re-offer lazily; (4) on upgrade, verify/recreate
the channel and check `NotificationManager.getNotificationChannel("beamtv_transfer").getImportance()`.

### 1.4 Mechanism C — ANR dialogs from main-thread I/O

`onCreate()` (`TransferService.java:100`) runs on the main thread: `LogStore.init` (directory
creation, queue-file line count of up to 1 MB), `loadHistory`, `restoreState`
(`getPersistedUriPermissions`, `openAssetFileDescriptor` against a documents provider —
cross-process binder + storage I/O, `TransferService.java:598-615`), `restoreBatchQueue` (JSON
parse + per-item permission checks, `TransferService.java:575`), `restoreSourceTree` (provider
query via `readDocumentName`, `TransferService.java:547`). A slow/awakening DocumentsProvider
makes service (re)start block the main thread for seconds. Combined with Mechanism A's restart
loop, service-start ANR ("BeanHouse TV isn't responding") dialogs also pop over the foreground
app. See also §3.4: every log line is synchronous dual-file I/O on the calling thread.

### 1.5 On-device verification plan (do this before fixing blind)

The installed 0.5.7 predates this repo; confirm which mechanism actually fires:

```
adb logcat -b events -s am_crash am_anr am_proc_start wm_on_top_resumed_gained_called
adb logcat -s BeamTV:*          # LogStore mirrors every event to logcat (LogStore.java writeEvent)
adb shell dumpsys notification --noredact | grep -A5 beamtv
adb shell dumpsys activity services com.beamtv.sender
adb shell dumpsys package com.beamtv.sender | grep targetSdk
```

If `am_crash`/`am_anr` entries correlate with the steals → A/C. If notification posts for IDs
42/43 spike at those times and the channel importance is > LOW → B.

---

## 2. Transfer service — foreground-service correctness, wake locks, retries

### 2.1 Foreground service type is bolted on by string surgery (fragile, High)

The real manifest (`AndroidManifest.xml:27`) declares `TransferService` with **no
`foregroundServiceType`** and the app requests no `FOREGROUND_SERVICE_SPECIAL_USE` permission
(`AndroidManifest.xml:3-8`). The Gradle parity build injects both by literal string replacement
on the merged manifest (`LegacyManifestShapeTask.restoreLegacyShape`,
`app/build.gradle.kts:26-70`), keyed on exact substrings of the legacy file. If the legacy
manifest drifts by one attribute the `replaceFirst` silently no-ops and a targetSdk-36 APK ships
that throws `MissingForegroundServiceTypeException`/`SecurityException` on every
`startForeground`. `specialUse` is also the wrong type — this is a data-transfer service;
`dataSync` (with its documented time limits handled) or `mediaProcessing` is defensible and
won't invite Play/OEM policy kills. And `@SuppressLint("ForegroundServiceType")`
(`TransferService.java:99,120`) hides the one lint check that would catch this.

### 2.2 Wake locks: no timeout, released only on serve-count zero, blockable forever (High)

`acquireTransferLocks()` (`TransferService.java:567`) takes a `PARTIAL_WAKE_LOCK` and a
`WIFI_MODE_FULL_HIGH_PERF` WifiLock with **no timeout**, on the first concurrent serve, released
when `activeServes` returns to 0 (`endServing`, `TransferService.java:566`). The serving socket
sets `setSoTimeout(15000)` (`listen`, `TransferService.java:433`) — but **SO_TIMEOUT only bounds
reads**. The transfer write loop (`TransferService.java:465`) blocks in
`OutputStream.write()`; a TV that stalls without closing the TCP connection (sleep, half-open
connection after power loss — a TV, so this happens) parks the worker thread in `write()`
indefinitely with the CPU wake lock and high-perf Wi-Fi lock held. There is no per-connection
watchdog and no `wakeLock.acquire(timeout)`. Same pattern for preparation locks
(`acquirePreparationLocks`, `TransferService.java:360`), though those at least pair with a
polling loop. Additionally `WIFI_MODE_FULL_HIGH_PERF` has been deprecated since API 29;
`WIFI_MODE_FULL_LOW_LATENCY` is the modern intent. All acquire failures are swallowed by
`catch(Exception ignored)` — battery bugs here will never appear in the otherwise-exhaustive
structured log.

Fix: `acquire(10 * 60_000)` style timeouts sized to the largest plausible chunk, plus a
per-serve stall watchdog (no bytes written in N seconds → close socket), plus logging.

### 2.3 Retry behavior: no storm, but background cancel churn (Medium)

Genuine credit: signaling reconnect uses exponential backoff, jitter, 5-minute cap and a
stability reset (`ReconnectBackoff.java:4-16`, `SignalClient.loop`, `SignalClient.java:36`);
HTTP listener restart backs off 250 ms → 5 s (`HttpListenerPolicy.java:5-13`); batch auto-advance
defaults to `stopOnError=true` (`TransferService.java:82`) so failures don't machine-gun the
queue. There is no unbounded retry storm.

The problems are the *triggers*: any route change cancels the active transfer and records a
retryable failure (`TransferService.java:142`), the offer path has a 12 s no-response fence
(`TransferService.java:302`) and a 4 s preflight timeout (`TransferService.java:51,266`) — each
producing an alerting terminal notification (§1.3). And the signaling client dials both
`192.0.2.10` and the Tailscale IP forever while the service lives (`DEFAULT_SIGNAL_HOSTS`,
`TransferService.java:41`); with the desktop off, that's a connect attempt pair every ≤ 5
minutes, forever, plus a **diagnostics upload attempt every 60 s forever**
(`diagnosticFlushTask`, `TransferService.java:96`) with 3.5 s connect timeouts per endpoint
(`LogStore.upload`, `LogStore.java`). A phone sharing a cat-cam folder never sleeps this radio.
Gate the flush cadence on queue size and back off when the collector is unreachable.

### 2.4 Preparation polling

Fixed 1000 ms poll of `/api/prepare/<id>` for the entire remote transcode
(`TransferService.java:322`) — a feature-length prepare is thousands of HTTP requests. Harmless
on LAN, wasteful on Tailscale. Poll at 2–5 s with the ETA available in the response.

---

## 3. Efficiency

### 3.1 The transfer data path itself is good

256 KiB read buffer, buffered socket output, ranged serving with range-merge accounting, and no
on-phone re-encode (preparation happens on the computer) — `TransferService.java:457,464,563-564`.
Progress publication is throttled to 350 ms with EWMA rate smoothing
(`onServedChunk`, `TransferService.java:414-425`). SHA-256 offer fingerprinting streams with a
250 ms UI throttle (`TransferService.java:284`) and results are cached per (job, mtime)
(`hashedJob`, `SourceHashCache` with 64 entries). Thumbnails are bounded (480×480, ≤ 512 KiB,
re-compress at q55 fallback — `createThumbnail`, `TransferService.java:526-533`) and serialized
by a semaphore. Memory ceiling during a large transfer is ~4 workers × ~0.75 MB of buffers —
fine.

### 3.2 But the whole file is still hashed before every first offer (Medium)

`beginFingerprintOrOffer` reads the entire selected film once for SHA-256 before offering
(`TransferService.java:284-288`), doubling storage I/O per delivery (a 4 GB film = 4 GB read,
then 4 GB served). The TV protocol supports a `hashUrl` (used by the source-library path,
`TransferService.java:494,507`). Offer immediately and let the TV fetch/verify the hash lazily
via `hashUrl`, or hash concurrently with serving.

### 3.3 Main-thread I/O in the activity (Medium)

`onActivityResult` → `selectBatch` → `describeSelection` runs `ContentResolver.query`,
`getType`, `openAssetFileDescriptor`, and `takePersistableUriPermission` **on the main thread
for up to `MAX_QUEUE_ITEMS` picked items** (`MainActivity.java:171,199,201,203`;
`BatchIntakePolicy.java:5`). Picking a large batch from a slow provider (SD card, cloud
provider) is a straight ANR path. Move intake to the existing executor and post results back.
Media metadata/track inspection is correctly off-main (`metadataExecutor`,
`MainActivity.java:72,215-230`).

### 3.4 LogStore writes two files synchronously on the calling thread per event (High)

`writeEvent` (`LogStore.java`, `emit`/`writeEvent`) opens, writes, flushes and closes **two**
`FileOutputStream`s (rolling log + upload queue) under a global lock, on whatever thread logged
— which is very often the **main thread** (all `handler.post` status paths, `notifyStatus`,
UI interaction logging at `MainActivity.java:113`). When the queue crosses 1 MB/2000 events,
`compactQueueLocked` re-reads the whole queue file, rewrites it and **fsyncs**
(`rewriteQueueLocked`, `output.getFD().sync()`) — still on the caller. During an active transfer
the service logs multiple events per second; this is death by a thousand `open(2)` calls plus
periodic main-thread fsync, all invisible because it's "just logging." Route all appends
through a single background logging thread with an in-memory bounded queue. This directly
violates the project's own debug-logging-gated principle: the logging is exhaustive but not
cheap, and it is not release-gated.

Also: every event is mirrored to logcat as a full JSON line (`Log.println` in `writeEvent`) —
in a release build that should be WARN+ only.

### 3.5 Notification update rate

`notifyStatus()` → `manager.notify(42, …)` fires at the 350 ms progress cadence
(`TransferService.java:125,414-425`), ~3 posts/s for minutes. Android throttles/drops fast
updaters, and every post is a binder transaction + SystemUI work. 1 update/s is plenty for a
progress bar; the docs themselves recommend ≥ 10 s. Cheap fix: raise the publish interval for
the *notification* (keep 350 ms for the bound in-app listener).

### 3.6 Reflection on hot-ish paths

`getScaledFrameAtTime` via reflection per thumbnail (`TransferService.java:530`,
`MainActivity.java:223,258`), `setChannelId` via reflection per notification build
(`TransferService.java:114,116`), channel creation via reflection (`TransferService.java:101`),
typed `startForeground` via reflection (`TransferService.java:121`). All exist only because the
legacy build path compiles against `platforms/android-23` (`build-apk.sh:6-20`) while Gradle
compiles against SDK 36 (`app/build.gradle.kts:75`). Reflection per notification build is
wasteful and, per §1.2, the reflective error-wrapping actively converts recoverable framework
exceptions into crashes. Compile everything against SDK 36 (minSdk 23 still enforced by lint /
`NewApi`) and delete every one of these.

---

## 4. Build configuration

- **targetSdk 28 in the source manifest** (`AndroidManifest.xml:2`) with the
  `ExpiredTargetSdkVersion` lint check explicitly disabled (`app/build.gradle.kts:150-156`).
  The stepping-stone commits (64f5bbc…139a8d3) raise the Gradle target to 36, but the shipped
  "parity" artifact is produced by rewriting the *legacy* manifest (§2.1). Two build systems
  producing one APK identity is a standing footgun; the legacy `build-apk.sh`/aapt-28.0.3 path
  should now be test-gate only, never an installable artifact.
- **The deliverable is a debug-variant APK signed with the debug keystore**
  (`signingConfigs.debug` with `androiddebugkey`/`"android"` password,
  `app/build.gradle.kts:88-101`; `parityDebugApk` task, root `build.gradle.kts:13-23`).
  `isDebuggable=false` is set, which mitigates the worst, but the release buildType exists and
  sets **`isMinifyEnabled = false`** (`app/build.gradle.kts:117`) — no R8 shrinking/optimizing
  for an app whose whole codebase would benefit (reflection removal is a prerequisite).
- `android.useAndroidX=false` (`gradle.properties`) and zero dependencies: genuinely lean APK
  (~950 KB per audit doc) — credit where due. The flip side is hand-rolled WebSocket/HTTP
  stacks that the team must now maintain (§5).
- `usesCleartextTraffic="true"` app-wide (`AndroidManifest.xml:10`). Correct for LAN serving,
  but scope it with a `networkSecurityConfig` allowing cleartext only to RFC1918/CGNAT ranges.
- Hard-coded shared secret `PREPARE_TOKEN` in source (`TransferService.java:40`) and an
  unauthenticated catalog/media server on `0.0.0.0:8790` (`TransferService.java:433`) — any
  device on the LAN can enumerate and download the shared folder. Known scope tradeoff per the
  system docs, but it belongs on the risk register.

---

## 5. Reliability — the "state-driven lifecycle" rework

The direction (one `ServiceStartupPolicy.evaluate()` decision, `reconcileServiceLifecycle` as
the single mutator) is right, and the teardown in `onDestroy` (`TransferService.java:617`) is
unusually thorough (generation fencing, socket sets, executor shutdown). Remaining issues:

1. **`stopSelf()` without startId** — `latestStartId` is captured (`TransferService.java:85,616`)
   but the idle branch calls bare `stopSelf()` (`TransferService.java:122`). A start command
   racing in (e.g., a notification action `PendingIntent.getService` firing) can be eaten:
   service destroyed, action lost, then STICKY recreates it — a full `onCreate` (HTTP listener
   bind, signaling reconnect, provider restores). Use `stopSelf(latestStartId)`.
2. **Start/stop flapping** — `reconcileServiceLifecycle` runs on every `publishStatusFeedback`
   (`TransferService.java:125`), so a transfer ending flips foreground→idle→`stopSelf`, and the
   next queue analysis/status tick calls `startService` again. Each flap risks the background
   `startService` throw (caught, `TransferService.java:122` — good) but leaves
   `lifecycleStartRequested=false` desync when `startService` is rejected while the decision
   still says keepStarted: the service then believes it isn't started, yet it *is* running
   (bound), and repeats the rejected `startService` on every subsequent trigger — a logged
   error per status change, forever. Add hysteresis (grace delay before idle stop) and a
   "start rejected until foregrounded" latch.
3. **`advertiseSource` self-repost loop** — if the route address changes between the two
   `currentRouteAddress()` reads, it `handler.post`s itself unconditionally
   (`TransferService.java`, `advertiseSource`); a flapping interface produces a tight
   main-looper loop with no backoff or generation guard.
4. **Bound-only zombie server** — with the activity open and nothing shared/active, the decision
   is IDLE, yet `onCreate` unconditionally started the HTTP listener on 8790 and the signaling
   client (`TransferService.java:100`); they run for the lifetime of the *binding*, not the
   decision. The "state-driven" model governs foreground/started state but not the actual
   resources. Tie listener + signal client lifetime to the decision too.
5. `restoreBatchQueue`'s `hasPersistedRead` per queued item (`TransferService.java:575`) —
   O(items × persisted grants) binder calls on the main thread at every service create.

---

## 6. Ranked fixes

| # | Sev | Fix | Where |
|---|-----|-----|-------|
| 1 | P0 | Stop crashing on foreground promotion: catch `ForegroundServiceStartNotAllowedException` (incl. reflective wrapper), defer promotion to next real foreground; delete the `IllegalStateException` rethrow | `TransferService.java:121-122` |
| 2 | P0 | Kill notification flapping: debounce ID 43 (post on 0→1 with idle-grace cancel), rate-limit alerting terminal posts, stop cancelling transfers on route change from the background; verify persisted channel importance on upgrade | `TransferService.java:565-566,142,125-126,101` |
| 3 | P0 | Reproduce the steal on the installed 0.5.7 with the §1.5 logcat/dumpsys recipe before shipping, then install the fixed build | device |
| 4 | P1 | Declare `foregroundServiceType` + FGS permission in the real manifest (prefer `dataSync`/`mediaProcessing` over `specialUse`); delete `LegacyManifestShapeTask` string surgery and the `ForegroundServiceType` lint suppressions | `AndroidManifest.xml:27`, `app/build.gradle.kts:26-70` |
| 5 | P1 | Move all LogStore file appends (and compaction/fsync) to a dedicated logger thread; logcat mirror WARN+ only in release | `LogStore.java` (writeEvent/compactQueueLocked) |
| 6 | P1 | Wake/Wi-Fi locks: acquire with timeout, add per-serve write-stall watchdog, switch to `WIFI_MODE_FULL_LOW_LATENCY`, log acquire failures | `TransferService.java:567,565-566,465` |
| 7 | P1 | Service `onCreate` restores (state/queue/source/history) off the main thread; batch intake (`describeSelection`) off the main thread | `TransferService.java:100,575,598`; `MainActivity.java:171,201-203` |
| 8 | P2 | Lifecycle hysteresis: `stopSelf(startId)`, idle-stop grace period, rejected-start latch; tie HTTP listener + signal client to the lifecycle decision | `TransferService.java:122,616,100` |
| 9 | P2 | Battery: back off the 60 s diagnostics flush when collector unreachable / queue empty; slow prepare polling to 2–5 s; notification progress posts ≥ 1 s | `TransferService.java:96,322,414-425` |
| 10 | P2 | Compile against SDK 36 everywhere; delete all reflection (`startForeground`, channels, `getScaledFrameAtTime`); enable R8 on release; retire the aapt-28 legacy build as an artifact path | `build-apk.sh`, `app/build.gradle.kts:117`, `TransferService.java:101,114,116,121,530` |
| 11 | P2 | Offer without pre-hashing the full file (serve `hashUrl` lazily) | `TransferService.java:284-288` |
| 12 | P3 | Scope cleartext to private ranges; move `PREPARE_TOKEN` out of source; note unauthenticated :8790 catalog on the risk register | `AndroidManifest.xml:10`, `TransferService.java:40,433` |
