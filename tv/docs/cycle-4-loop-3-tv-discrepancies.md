# Cycle 4 / Loop 3 — TV intended/professional/current discrepancy audit

Date: 2026-07-15  
Scope: latest `<tv-project>` tree, offline TV app only  
Method: each intended feature was compared with the interaction, state,
feedback, recovery and diagnostic behavior expected from a professional TV
media application. Security-only observations and claims requiring hardware,
services or deployment are excluded.

| ID | Feature | Intended / professional behavior | Current result, severity, root cause and evidence |
|---|---|---|---|
| C4D-01 | Home / recents | Resume and availability are visible; stale local or remote media never appears playable. | Aligned. Stable media identity, availability decoration and resume state are reconciled before action (`mediaAvailability`, `decorateMediaAvailability`). |
| C4D-02 | Internal/USB discovery | Large trees index incrementally with truthful progress, cancel/resume and retained prior library on failure. | Aligned. Generation-scoped incremental scanning, saved checkpoints and cancellation prevent blocking or stale completion (`reconcileLibrary`, `enhanceScanState`). |
| C4D-03 | Library view | Search, filters, folders, source, sort and pagination are remote-operable, durable and honestly clearable. | Aligned. Guarded preferences and focus restoration cover every view transition (`bindLibraryViewMenus`, `safeStoreText`). |
| C4D-04 | Details and file mutation | Metadata/actions are complete; rename/delete show busy, result and recoverable failure without losing focus. | Aligned. One-shot mutation ownership and terminal dialogs preserve route and identity (`confirmDelete`, rename/delete handlers). |
| C4D-05 | Browse sources | Connected computers/phones expose folders, paging and retry; stale responses cannot replace the active source. | Aligned. Request generations, source identity and explicit loading/error/empty states cover browsing (`loadSources`, `loadSourcePath`). |
| C4D-06 | Compatibility/preparation | Unsupported media offers prepare/play-original/retry/cancel/background choices with durable progress. | Aligned. Preparation jobs are generation scoped, persisted and diagnosable (`startPreparation`, `showPreparationProgress`). |
| C4D-07 | Up Next/history | Play all, shuffle, play-next, reorder, remove, clear and replay history work entirely by D-pad. | Aligned. Immutable queue transitions and first-class recent history expose the expected professional queue surface (`queue*`, `enhancePlaybackQueueHistory`). |
| C4D-08 | In-player queue | Queue opens over playback, highlights current media and provides bounded, disabled controls where action is impossible. | Aligned. Queue menu reconstruction retains playback context and honest move/remove states (`buildQueueMenu`, queue control handlers). |
| C4D-09 | Core playback | Play/pause, seek, ±10 seconds, progress, buffering and failure recovery have visible focus and truthful state. | Aligned. Attempt-scoped prepare/buffer watchdogs and semantic controls cover the playback lifecycle (`playMedia`, player watchdog helpers). |
| C4D-10 | Audio/subtitles | Track menus identify current/default choices, remember preferences and explain unavailable choices. | **P1 fixed during sidecar re-audit.** Track discovery, guarded language preferences and cache/fallback logic cover local and remote media. The downloaded-content validator previously treated a format header as sufficient for VTT/ASS/SSA/SAMI, allowing cue-less files into cache. Validation now requires a real timing/dialogue/sync cue, and an adversarial suite proves six formats plus case-insensitive, language/forced/CC-aware video-to-sidecar mapping (`validateInspection`, `adjacentSubtitles`). |
| C4D-11 | Player information | A viewer can inspect useful media/session information without raw or misleading placeholders. | Aligned. Invalid metadata is isolated and missing values display as Unknown (`showPlayerInfo`). |
| C4D-12 | Resume/completion/return | Resume is checkpointed, completion is cleared, replay starts correctly and Back restores prior context. | Aligned. Local/remote compatibility keys and lifecycle checkpoints are guarded (`checkpointPlayback`, completion/return handlers). |
| C4D-13 | Playback recovery | Failures are classified and offer actions that preserve title, queue and playback intent. | Aligned. Retry, preparation and network-health recovery remain attempt scoped (`showPlaybackFailure`, recovery handlers). |
| C4D-14 | System transfers | Admission checks capacity before acceptance; queue, cancel, integrity and restart recovery remain truthful. | Aligned. Serialized admission and immutable destination reservation cover race and recovery cases (`checkTransferPreflight`, `queueTransfer`). |
| C4D-15 | Direct resumable transfers | Interrupted uploads resume safely, deletion cannot race resumption and settled bytes match filesystem state. | Aligned. Schema-pruned checkpoints, resume guards and integrity settlement cover direct transfers (direct-partial helpers). |
| C4D-16 | Transfer activity/history | Active, queued, retryable, completed, canceled and failed states expose progress and next action. | Aligned. Bounded history, retry metadata and canonical terminal handling are present (`enhanceTransferQueue`, `enhanceTransferHistory`). |
| C4D-17 | Storage inventory/destination | Internal/USB capacity, reserved bytes and destination availability are visible before a transfer starts. | Aligned. Storage inventory, per-root free space and guarded destination state back admission (`readStorage`, `transferPlan`). |
| C4D-18 | Storage management | Multi-select move/delete provides capacity/collision checks, progress, cancel safety and partial-failure detail. | Aligned. Snapshot selection and semantic operation progress prevent ambiguous bulk mutations (storage operation helpers). |
| C4D-19 | Connected devices | Devices shows current identity/name/presence and separates live, cached, loading, empty and error states. | Aligned. Snapshot validation and stale-request rejection keep the roster truthful (`loadDevices`, `acceptSourceDeviceSnapshot`). |
| C4D-20 | Settings/connectivity | Playback preferences and House Courier endpoint changes are guarded, reversible and reconnect dependents. | Aligned. Safe scalar persistence, reset and route rebinding preserve the in-memory transition (`setDesktopBaseUrl`, `bindLogActions`). |
| C4D-21 | Network Health | A local-link test has an inert busy state, measured result, timeout and explicit retry. | Aligned. Request-local one-shot settlement prevents duplicate/stale diagnostic results (`runNetworkDiagnostic`, `enhanceNetworkDiagnostics`). |
| C4D-22 | Diagnostics | Recent logs expose cause, context and correlation IDs on-TV so an error can be root-caused quickly. | **P1 fixed.** The former viewer rendered only time/level/component/event, hiding the retained `error`, reason and transfer/playback/job/source identity. `diagnosticEventSummary` now shows escaped, bounded cause and IDs; `showDiagnosticViewer` exposes every retained event. Root: presentation discarded structured fields already collected by `logEvent`. |
| C4D-23 | D-pad/accessibility/feedback | Every visible action is reachable, named and honestly disabled; dense content fits a fixed TV viewport. | **P1 fixed during post-fix re-audit.** The first detailed viewer put 20 multi-line events in the fixed modal, then an intermediate six-event page still allowed worst-case wrapped fields to clip. It now uses one bounded event per page, Newer/Older/Close focus targets and honest endpoint disables; CSS bounds and wraps the surface (`showDiagnosticViewer`, `.diagnostic-event-list`). |
| C4D-24 | Back/background/exit | Back closes the topmost layer, background checkpoints active work and exit releases owned resources. | Aligned. Modal/player/route ordering and lifecycle ownership remain explicit (Back/lifecycle handlers). |
| C4D-C1 | Chapters/frame previews | Professional chapter/frame preview requires media metadata or frame extraction unavailable to this Tizen web runtime. | Excluded platform constraint; no false capability is presented. |
| C4D-C2 | Always-on TV server/background receiver | A packaged Tizen web app cannot provide the requested conventional always-on host service. | Excluded platform constraint; sender/House Courier architecture remains explicit. |
| C4D-C3 | Universal codec/HDR/removable-storage guarantee | Playback and removable storage vary by firmware, container, tracks and physical media. | Excluded platform/content variability; probing, preparation and physical acceptance remain required. |

## Mandatory post-fix re-audit

The first fix corrected C4D-22 by presenting 20 detailed diagnostic events.
The immediate TV interaction pass found that this could exceed the fixed modal
height and offered no reliable D-pad scrolling. An intermediate six-event page
still allowed six maximum-length wrapped events to exceed the viewport. The
viewer therefore uses one bounded event per page with Newer/Older/Close
controls, named dialog/log semantics, disabled page boundaries and bounded
wrapping. A hostile-data pass also found that persisted diagnostic strings
could be arbitrarily long; all heading, detail and correlation fields are now
clipped before escaped display.

The subtitle sidecar pass then exercised representative SRT, VTT, ASS, SSA,
SMI and SAMI content and adversarial neighboring filenames. It found and fixed
header-only files being accepted without playable cues. The final complete
pass repeated all 24 features and three constraints and found no further
material offline TV discrepancy.

## Verification

- `node --check js/app.js` passed.
- Dedicated diagnostic detail, escaping, malformed-data, length-bound, event paging,
  D-pad and CSS contracts passed.
- Representative six-format subtitle parsing/validation and adversarial
  video-to-sidecar mapping tests passed.
- Focused diagnostics/player/robustness regressions passed.
- The complete fail-fast offline `webUnitTest/*.test.js` suite passed 31/31.
- A final quiet syntax and full-suite pass also passed.
- No TV, phone, LAN, USB, deployment target or external service was contacted.

This worker completes Cycle 4 / Loop 3 only. The primary orchestrator retains
ownership of later cycle/loop dispatch and reconciliation.
