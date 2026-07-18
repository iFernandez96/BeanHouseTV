# Cycle 6 / Loop 2 — final TV per-feature robustness audit

Date: 2026-07-15  
Scope: latest `<tv-project>` tree, offline TV app only  
Method: every intended feature was stressed for invalid/corrupt input, async
replacement, cancellation and timeouts, persistence failure, stale callbacks,
background/exit lifecycle, focus restoration and resource settlement. Player
seek/focus, the canonical eight-control overlay, More/submenu unwind and
in-player queue focus received explicit behavioral stress. Security-only issues
and claims requiring physical hardware, services or deployment are excluded.

| ID | Feature | Robustness result, severity/impact/root cause/evidence |
|---|---|---|
| C6R-01 | Home / recents | Aligned. Malformed records are normalized, unavailable remote/local titles remain honest, cutoff corruption fails open, persistence failure leaves clear operations unchanged, and focus returns to the affected rail. |
| C6R-02 | Internal/USB indexing | Aligned after C6R-20. Traversal is bounded, generation owned, cancelable and checkpointed; storage-root enumeration, file lookup, folder listing and media-content indexing now also have exactly-once timeout settlement, so a missing native callback cannot strand the scan or thumbnail queue. |
| C6R-03 | Library state | Aligned. Corrupt filter/sort/facet/page state is normalized; rerender restores stable control identity or a safe first action; failed storage writes produce explicit non-durability feedback. |
| C6R-04 | Details and file mutation | Aligned after C6R-20. Invalid names/collisions, deletion/rename errors and modal dismissal preserve ownership; bounded rename/delete callbacks now convert a silent native stall into retryable terminal feedback and suppress a late completion after timeout. |
| C6R-05 | Sources and devices | Aligned. Roster/catalog/path/probe/integrity fetches are bounded; route/request generations reject stale results; invalid payload, offline, timeout and retry states settle loading and restore usable controls. |
| C6R-06 | Compatibility/preparation | Aligned. Invalid phone/desktop input is rejected before POST; start/poll/cancel time out; generations reject late jobs; background recovery, deferred cancellation and corrupt persisted jobs settle through existing recovery states. |
| C6R-07 | Page-level Up Next/history | Aligned. Queue normalization removes malformed/duplicate references, caps restored state, uses immutable transitions, preserves stable IDs and disables invalid boundaries/actions. |
| C6R-08 | In-player Up Next | Aligned after Loop 1 and fresh stress. Entry chooses the first enabled action; preferred IDs use exact dataset comparison; reorder preserves an enabled action or same-row fallback at a new boundary; removal picks a surviving neighbor; clear/empty chooses Close. Queue IDs containing separators remain parsed with `lastIndexOf(':')`. |
| C6R-09 | Canonical player overlay | Aligned. Exactly one renderer exposes eight essential controls; advanced choices remain only under More, hidden chrome has deterministic fallback, and auto-hide is suspended while paused, scrubbing or in a menu. |
| C6R-10 | Timeline/media/button seek | **P1 fixed.** Relative, timeline and Previous/restart AVPlay callbacks captured no playback attempt. Impact: a completion arriving after Stop or title replacement could log/update the replacement player; timeline success/failure could call `play()` on it. Root: request initiation was attempt scoped elsewhere, but seek completions were not. All three seek paths now capture `playbackId` and require both `playing` and matching attempt before any callback side effect (`js/app.js:617,621-623`; stale-callback behavioral test). |
| C6R-11 | More/submenu unwind | Aligned. Audio/Subtitles/Info reconstruct their exact Playback Options parent; More/Queue close one top layer; malformed menu types safely use top-level close; disabled options remain inert and D-pad navigation skips them. |
| C6R-12 | Audio track selection | Aligned. Track metadata parsing is isolated, restored preferences fall back safely, invalid selection leaves the dialog/focus intact, success persists bounded preference and returns to Audio parent. |
| C6R-13 | Subtitle selection/cache | Aligned after C6R-20. Parser/mapping limits, remote timeout, attempt/item guards, fallback embedded/off state, sync bounds, active-file protection, quota/TTL/LRU and partial-delete truthfulness isolate failures without stopping video. Native cache lookup/delete callbacks now share the same timeout boundary. |
| C6R-14 | Player information | Aligned. Missing/malformed telemetry becomes Unknown, the modal is named, Back is parent aware and no asynchronous resource remains owned by the view. |
| C6R-15 | Resume/completion/return | Aligned. Timed/background checkpoints are guarded, completion clears progress, queue countdowns are generation canceled, and return context/focus degrades safely if the original element disappeared. |
| C6R-16 | Playback prepare/buffer/recovery | Aligned. Attempt-scoped AVPlay callbacks plus prepare/buffer watchdogs bound stalls; stop/failure/completion clear watchdog, timer, cached-subtitle and AVPlay ownership before presenting recovery. |
| C6R-17 | System transfer admission | Aligned after C6R-20. Invalid metadata/capacity, concurrent admission, immutable destination, FIFO reservations, verification, cancel/retry and stale system-download state settle canonically. Capacity preflight/admission and completed-file lookup can no longer wait forever for Tizen. |
| C6R-18 | Direct/resumable transfer | Aligned after C6R-20. Fingerprints, exact offsets, chunk bounds, integrity, reconnect checkpoints, delete exclusion, retention and background pause guard corrupt/missing/competing partial state. Capacity, partial lookup/delete and final rename now have bounded exactly-once settlement. |
| C6R-19 | Transfer activity/history | Aligned. Active/queued/partial/history models are capped and normalized; rate/ETA stall state, retry metadata and terminal persistence remain explicit under interruption. |
| C6R-20 | Storage/bulk operations | **P1 fixed in this formal pass.** Storage inventory, capacity checks, file lookup/listing, rename/delete/copy/move and content-indexing calls assumed Tizen would invoke success or failure. Trigger: a firmware/service callback is omitted during a storage race, device detach, content-index delay or platform fault. Impact: Storage/Library could remain busy indefinitely; more critically, `transferAdmission` retained its reservation and blocked every later queued transfer. Root: Promise/network paths were bounded, but callback-style native APIs had no shared settlement owner. `boundedNativeCallback` now provides finite operation-specific timeouts, synchronous-exception handling, cancellation and exactly-once completion; all storage/capacity/filesystem/content consumers enter thin wrappers, so late callbacks after failure are inert (`js/app.js:301-311`; Cycle 6 Loop 2 behavioral test). |
| C6R-21 | Settings/connectivity/network | Aligned. Endpoint validation and generation invalidation close old sockets/peers; diagnostics use one-shot timeout settlement; corrupt persisted values fall back and reversible controls regain focus. |
| C6R-22 | Diagnostics/logging | **P1 fixed.** Events had subsystem context but no enforced schema/redaction boundary, so credential-bearing URLs/errors could be persisted and correlation fields varied by caller. All existing `logEvent`/`playbackLog` call sites now enter one schema-v1 envelope with ISO timestamp, severity, correlation/request/attempt IDs, component, route, operation, bounded sanitized details/error and compatibility aliases. Legacy persisted events are sanitized before display/upload; tokens/auth/cookies/credentials/direct personal identifiers and credential-like strings are redacted; identical WARN/ERROR events and rapid UI activations are bounded. Window errors and unhandled rejections use the same root (`js/structured-logging.js`, `docs/structured-logging.md`, structured logging behavioral test). |
| C6R-23 | Global D-pad/accessibility/focus | Aligned. Disabled controls are excluded, dialogs receive names, async busy actions prevent duplication, player action/timeline/menu focus survives seek, nested Back unwinds once, and rerender fallback is deterministic. |
| C6R-24 | Background/pagehide/exit resources | Aligned after C6R-20. Queue countdowns cancel, resume and transfer checkpoints persist best effort, direct transfer pauses, AVPlay/watchdogs/timers/cache release, WebSocket/WebRTC handlers detach, native callbacks settle once, and late generation/callback completions lose authority. |
| C6R-C1 | Chapters/frame previews | Excluded platform constraint: AVPlay has no chapter inventory or frame-at-time extraction. |
| C6R-C2 | Always-on TV host | Excluded platform constraint: foreground packaged Tizen web-app lifecycle cannot provide a conventional always-on server. |
| C6R-C3 | Universal codec/HDR/USB behavior | Excluded platform/content variability; capability probing, preparation and physical acceptance remain required. |

## Explicit player and queue stress

The canonical renderer was re-counted rather than inferred from dead source:
one renderer, eight persistent controls and no Audio/Subtitles/Repeat/Speed/
Aspect/Info base-row controls. Hidden/visible chrome, D-pad timeline preview and
commit, media 412/417, button seek and menu-preserved media seek retain the live
focus element. Timeline Select toggles playback and its ARIA position updates
only while the current playback owns the UI.

The stale-callback simulation starts relative, timeline and Previous/restart
seeks, replaces `playbackId`, then delivers both AVPlay completion and failure.
Neither callback may play, log, update UI or reset the controls timer. The same
callbacks still act for their originating attempt. This closes the only newly
found cross-session player mutation path; prepare, buffering, subtitle and
queue-countdown callbacks already carried attempt/generation authority.

More was stressed at every parent edge: Back or successful selection from Audio
and Subtitles returns to the matching current-value item; Media Info's button
and Back return to Info; More Back returns to the base More button. Up Next was
stressed with empty, one-, two- and three-item queues, disabled first/last move
buttons, reorder into a boundary, removal of first/middle/last items, clear and
IDs containing colons. Focus remains useful and no unavailable control is
selected.

## Native callback settlement stress

The fresh pass compared every callback-style Tizen consumer with the already
bounded Fetch, XHR, AVPlay and preparation paths. Capacity and removable-root
discovery had no timeout in five transfer consumers and three library/storage
consumers. The adjacent review found the same assumption in file lookup,
directory listing, delete, rename, copy/move and thumbnail content-indexing
steps. These were one systemic ownership defect, not independent UI patches.

`boundedNativeCallback` now owns one timer and one terminal result. It handles a
synchronous platform or success-handler exception, suppresses duplicate or
post-timeout success and failure, and exposes cancellation for an owning
lifecycle when needed.
Thin operation wrappers apply appropriate 8–30 second limits. The behavioral
test withholds both callbacks, advances the watchdog, then delivers late
success and failure and verifies that neither can replace the timeout result.
It separately verifies synchronous success leaves no watchdog and synchronous
failure settles through the same error path. Source contracts ensure the raw
native APIs occur only inside the wrappers.

## Mandatory post-fix re-audit

The previously landed seek fix guarded relative and timeline completions. Its
immediate adjacent-path audit found Previous/restart used the same unowned
AVPlay callback shape, so it received the identical attempt guard. Resume seek
already logs only when its `attemptId` is current; prepare/buffer listener
callbacks check the attempt; remote subtitle preparation checks attempt and
item; queue countdown uses a generation; player teardown clears seek timers
and watchdogs.

This formal pass then found the native storage settlement defect. The immediate
adjacent review expanded the fix from inventory and transfer admission to every
filesystem and content-indexing consumer. Timeout errors follow each feature's
existing failure route: inventory drains waiters and releases queued work;
preflight rejects; admission releases its reservation and schedules the queue;
mutations restore enabled controls/focus or advance bulk progress; scans retain
their checkpoint; subtitle/thumbnail failures remain isolated. A completion
after any timeout is discarded by the shared owner.

The post-fix pass also verified seek guards run before `play()`, logging, UI
updates and timer restoration on both success and failure. Synchronous seek and
native exceptions remain attributable to the active call. Stop, failure,
completion, background and orderly exit settle their owned resources once. The
second complete 24-feature robustness comparison found no further material
offline gap.

## Structured logging extension re-audit

The final user requirement was applied at the existing logging root, not at 87
individual callers. The shared module normalizes UI, source/API, preparation,
transfer, playback, storage, connectivity and application lifecycle events into
one schema while retaining collector/viewer aliases. Correlation derives from
the strongest already-owned request/playback/transfer/job/source identifier and
falls back to the session. Recursive redaction and bounds run before local
persistence, console output or collector batching; persisted legacy records are
also re-enveloped on startup.

The behavioral pass injected nested authorization, cookie, password, token,
API-key URL, Bearer header, error-stack, circular and oversized values and found
no raw secret in the resulting envelope. Stable dedup keys were verified across
object key order, two identical rapid errors produced one queued event plus one
visible suppression count, and both global failure channels retained their
Error while routing through `logEvent`. Generic UI activation logs only a
dataset control category and a short safe enum; user text, paths and arbitrary
identifiers are omitted. Full conventions are in `docs/structured-logging.md`.

## Verification

- `for f in js/*.js; do node --check "$f"; done` passes all 7/7 current
  JavaScript files on both stable final gates.
- Focused behavioral tests inject late relative/timeline/Previous seek success
  and failure after playback replacement and verify zero replacement effects.
- Player focus, canonical overlay, submenu parent, queue boundary/removal and
  track/subtitle preference/cache tests pass.
- Focused source/preparation timeout, transfer admission/resume, storage,
  connectivity, diagnostics and lifecycle contracts pass.
- Native callback tests cover withheld success/failure, timeout, late duplicate
  suppression, synchronous completion/exception and wrapper-only raw API use.
- Focused logging tests cover schema, recursive bounds/redaction, correlation,
  stable deduplication, rapid duplicate suppression and both global failures.
- `for f in webUnitTest/*.test.js; do node "$f"; done` passes all 44/44 test
  files on both stable final gates. The source/test mtime-manifest hash remained
  `b1b9dcc1968a4d389a5d10bab92fd281a0863de33c2de47f6046185eec17c5ab`
  before, between and after the two passes.
- No TV, phone, LAN, USB, deployment target or external service was contacted.

This worker completes Cycle 6 / Loop 2 only. The primary orchestrator retains
ownership of later orchestration and deployment decisions.
