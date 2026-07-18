# Cycle 5 / Loop 1 — TV professional parity audit

Date: 2026-07-15  
Scope: latest `<tv-project>` tree, offline TV app only  
Method: all intended features were compared with mature local-media TV apps
for discoverability, D-pad operation, state honesty, recovery, storage control
and diagnostics. The new subtitle format-validation and video-sidecar mapping
corpus was retained as a non-regression authority. Security-only observations
and claims requiring hardware, services or deployment are excluded.

| ID | Feature / mature-app expectation | Latest comparison | Severity, impact, root cause and exact evidence |
|---|---|---|---|
| C5TV-01 | Home discovery/resume | Continue Watching and recent local/remote titles preserve progress, route identity, availability and fallback art; each populated rail can be cleared without destroying media state. | **P2 fixed.** Neither Home rail had a clear action. Both now expose a D-pad Clear control and confirmation. A persisted per-rail cutoff hides only the current snapshot; video records, favorites, watch state and resume positions remain untouched, while a later play/add timestamp makes the title reappear. Persistence commits before the in-memory view, malformed cutoffs fail open, and completion restores focus inside the cleared rail (`js/home-rails.js`, `home-rail-clear.test.js`). |
| C5TV-02 | Internal/USB discovery | Indexing is incremental, bounded, cancelable and checkpointed without discarding a prior usable library. | Aligned (`reconcileLibrary`, scan-state contracts). |
| C5TV-03 | Library | Search, filter, sort, facets, paging, stable ordering, queue actions and honest empty states are remote-operable. | Aligned (`orderedLibraryMedia`, library view/menu helpers). |
| C5TV-04 | Details/file management | Resume/restart, favorite/watched, queue, preview retry, rename/delete and unavailable-media gating are complete. | Aligned (details and mutation handlers). |
| C5TV-05 | Sources | Device discovery, nested browsing, recursive search, paging, thumbnails, refresh, retry and offline states are explicit. | Aligned (`loadSources`, `loadSourcePath`, source contracts). |
| C5TV-06 | Compatibility/preparation | Unsupported media offers original/prepared playback, save, retry, cancel and background progress for desktop and mobile sources. | **P1 fixed from physical diagnostic evidence.** Phone catalog items were always POSTed as desktop `{source,path}`, so House Courier rejected an online, playable phone source as `Source unavailable`. Source-aware request construction now sends a rebased reachable `inputUrl` plus required name/size for phones, retains `{source,path}` for registered desktop roots, and rejects offline/malformed inputs locally with actionable UI before any POST. Prepared queue restoration follows the same phone URL path (`js/preparation-request.js`, `preparation-request.test.js`). |
| C5TV-07 | Up Next/history | Play-all/shuffle/play-next, reorder/remove/clear, previous and replayable bounded history work by D-pad. | Aligned (queue pure-state helpers and Recently Played surface). |
| C5TV-08 | In-player queue | Queue edits and title switching preserve playback context and disable impossible moves/actions. | Aligned (`showPlayerQueueMenu`, queue contracts). |
| C5TV-09 | Core playback | Play/pause, media keys, ±10-second acceleration, timeline seek, buffering, speed, aspect and bounded recovery are visible and focused. | Aligned within AVPlay (`handlePlayerKey`, playback watchdogs). |
| C5TV-10 | Audio/subtitles/cache | Mature players expose track/off/language/sync choices and make downloaded subtitle cache usage removable from the UI. Track selection, parser validation, mapping, LRU/TTL/byte limits and failure isolation existed, but the cache remained invisible and could only be reclaimed automatically. | **P2 fixed.** Users could not inspect or intentionally reclaim up to 32 MB of transient TV storage. Root: the cache policy exposed only prepare/prune/recover, with no user-management surface. Settings now shows file count/bytes/limits and a D-pad Clear action with inert progress and terminal feedback (`js/app.js:553-556`; `js/subtitle-cache.js:67-70`). |
| C5TV-11 | Player information | Container, duration, codecs, resolution, frame rate, language, channels, sample rate and bitrate are useful or honestly Unknown. | Aligned (`showPlayerInfoMenu`). |
| C5TV-12 | Resume/completion/return | Timed/background checkpoints, completion clearing, replay, context return and countdown cancellation are durable. | Aligned (checkpoint, completion and restore handlers). |
| C5TV-13 | Playback recovery | Classified failure actions retain media/queue intent and expose retry, preparation or network-health paths. | Aligned (attempt-scoped recovery/watchdog contracts). |
| C5TV-14 | System transfers | Preflight capacity, reservation, FIFO controls, immutable destination, verification and restart recovery are truthful. | Aligned (transfer admission and parity suites). |
| C5TV-15 | Direct resumable transfers | Pause/checkpoint/resume, integrity, deletion exclusion and exact terminal settlement cover interruptions. | Aligned (direct-resume contracts). |
| C5TV-16 | Transfer activity/history | Active rate/ETA, queued order, partials, retry and canonical completed/failed/canceled history are visible. | Aligned (transfer enhancement/history helpers). |
| C5TV-17 | Storage inventory/management | Internal/USB capacity, reservations, destination, bulk move/copy/delete and transient cache reclamation are accessible. | Aligned after C5TV-10. Subtitle cache bytes and clearing now complement video storage management; hardware acceptance remains excluded. |
| C5TV-18 | Bulk media operations | Selection, projected reclaim, capacity/collision checks, progress and partial-failure details remain explicit. | Aligned (storage-operation helpers). |
| C5TV-19 | Devices | Live names/presence, loading/error/empty/cached states and Browse actions distinguish current devices truthfully. | Aligned (`loadDevices`, validated device snapshots). |
| C5TV-20 | Settings/connectivity | Playback preferences, endpoint management, diagnostics, network health and cache management are named and reversible. | Aligned after C5TV-10 (`enhanceSubtitleCacheControls`). |
| C5TV-21 | Network Health | Route-local RTT/throughput/title headroom has busy, timeout, result and retry states. | Aligned (`runNetworkDiagnostic`). |
| C5TV-22 | Diagnostics/triage | Structured cause/context/correlation IDs are viewable in bounded D-pad pages and manually sendable. | Aligned (Cycle 4 Loop 3 diagnostic viewer). |
| C5TV-23 | D-pad/accessibility/feedback | Every visible action is focusable or honestly disabled; async work exposes semantic busy/result feedback. | **P1 fixed.** Cache clear adds a live status, disabled busy control, terminal toast and focus recovery. Physical acceptance then exposed an unrelated-click crash in the delegated remote-recent handler. Root: its ancestor walk could stop at `document` and dereference a missing `dataset`; the same latent fall-through existed in three transfer delegates. All four now reject `document`/missing datasets before action dispatch, with a five-assertion regression contract (`js/app.js`, `physical-click-delegation-regression.test.js`). |
| C5TV-24 | Back/background/exit | Back unwinds the top layer, lifecycle work checkpoints and owned playback/network resources close cleanly. | Aligned (Back and lifecycle handlers). |
| C5TV-C1 | Chapters/frame seek previews | AVPlay provides neither chapter inventory nor frame-at-time extraction. | Excluded platform constraint (`docs/avplay-capabilities.md`). |
| C5TV-C2 | Always-on TV server/background receiver | A packaged Tizen web app cannot provide the requested conventional always-on server. | Excluded platform constraint; sender/House Courier remains the supported architecture. |
| C5TV-C3 | Universal codec/HDR/removable-storage guarantee | Firmware, stream/container tracks and physical media vary. | Excluded platform/content variability; probing, preparation and hardware acceptance remain required. |

## Mandatory post-fix re-audit

The first implementation added cache count/bytes, policy limits and a Clear
action while protecting the active subtitle. The immediate fresh pass found
an honesty issue: the prior adapter swallowed filesystem deletion failure and
cache removal discarded metadata regardless, so a manual clear could claim
space that the TV had not reclaimed. Deletion now rejects on failure,
`removeEntry` retains failed entries, and `clear` reports successful and failed
files/bytes separately. A subsequent independent semantic pass found the UI
still styled a partially failed clear as success, while automatic quota pruning
reduced its working counters before a deletion actually succeeded. Settings now
reports partial failure with a retryable error, and pruning counts only completed
deletions and continues through eligible LRU entries until the real indexed
state is within bounds or every candidate has been tried. The same pass found that a metadata quota exception
could reject an otherwise valid downloaded subtitle; metadata persistence is
now best-effort so playback remains available for the current session.

Physical TV acceptance subsequently found that an unrelated click could bubble
into the remote-recent document delegate, whose ancestor search stopped at the
`document` sentinel and dereferenced `document.dataset`. A root-class audit of
every document click delegate found the already-patched remote-recent path plus
three analogous latent transfer queue/retry/cancel paths. Each now rejects the
sentinel and a missing dataset before dispatch. The regression suite covers all
four delegates; every other click delegate already gates dataset access through
an explicit guard or its action predicate.

The Home re-audit then treated Clear as presentation state rather than media
mutation. Independent cutoffs were chosen over deleting rows or resetting
positions: the current Continue Watching or Recently Played/Added snapshot is
hidden across restart, but a subsequent playback or transfer receives a newer
timestamp and naturally reappears. A simulated persistence failure leaves both
memory and display unchanged and offers an in-dialog retry. Malformed/future
stored values fail open rather than hiding the Home rails indefinitely.

Finally, physical diagnostics supplied by the primary acceptance pass showed
two `job_start_failed: Source unavailable` events while the phone was online
and serving its catalog/probe. The request path was audited end to end against
House Courier's documented two input forms. The TV had unconditionally used
the desktop-catalog form. The new pure request policy selects URL input for a
phone, validates online state/address/name/size before submission, preserves
optional digest metadata and retry, and keeps desktop roots on catalog input.
A queued prepared phone title also rebuilds its live phone URL rather than a
nonexistent desktop `/media?source=<phone>` URL.

The final complete pass repeated all 24 comparisons and three constraints.
It found no further material offline TV professional-parity gap. The expanded
SRT/VTT/ASS/SSA/SMI/SAMI validation and exact-prefix/tag-aware video mapping
corpus remains unchanged and passing.

## Verification

- `node --check` passed for `js/app.js`, `js/subtitle-cache.js`,
  `js/home-rails.js`, and `js/preparation-request.js`.
- Focused parser/mapping, cache, integration, diagnostic and Cycle 5 contracts
  passed, including active-file protection, partial-delete feedback, failed-LRU
  continuation and metadata quota injection.
- The physical-click delegation regression passed five sentinel guards; the
  full delegate audit found no remaining unsafe `document.dataset` fall-through.
- Four Home cutoff transition tests passed: independent persistence,
  snapshot/new-activity boundaries, non-mutation, and corrupt-state recovery.
- Four source-aware preparation tests passed: phone URL input, desktop catalog
  input, actionable no-POST preflight failures, and retry/integrity metadata.
- The complete fail-fast offline `webUnitTest/*.test.js` suite passed 36/36.
- A final quiet syntax and full-suite pass also passed.
- No TV, phone, LAN, USB, deployment target or external service was contacted.

This worker completes Cycle 5 / Loop 1 only. The primary orchestrator retains
ownership of later cycle/loop dispatch and reconciliation.
