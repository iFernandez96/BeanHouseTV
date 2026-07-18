# Cycle 6 / Loop 3 — final TV intended/professional/current discrepancy audit

Date: 2026-07-15  
Scope: final `<tv-project>` tree, offline TV app only  
Method: each intended feature was compared with mature local-media/streaming TV
patterns and the exact current implementation. Player focus/seek/queue/menu and
the complete structured-logging boundary received fresh adversarial re-audits.
Security-only issues and claims requiring physical hardware, services or
deployment are excluded.

| ID | Intended behavior | Professional pattern | Exact current discrepancy, severity/impact/root cause/evidence |
|---|---|---|---|
| C6D-01 | Home shows current resume/recent media without damaging history. | Stable local/remote identity, availability/progress, non-destructive per-rail clearing and honest empty states. | Aligned. Cutoff clearing preserves videos, preferences, history and progress; corrupt cutoffs fail open and failed persistence leaves the rail unchanged (Home rail/remote-recent contracts). |
| C6D-02 | Internal and USB discovery builds a usable library without blocking. | Incremental generation-owned scan with cancel/checkpoint/limits, prior-good-state retention and disconnected-media honesty. | Aligned. Storage enumeration, file lookup, folder listing and content indexing now have bounded exactly-once native settlement; scan checkpoint/generation behavior remains intact (`reconcileLibrary`, scan/storage/native-callback contracts). |
| C6D-03 | Library search/filter/sort/facets/paging remain remote operable. | Normalized guarded state, stable ordering, exact focus restoration and meaningful empty/loading states. | Aligned (library parity/speed and persistence contracts). |
| C6D-04 | Details and file management support resume/restart/favorite/watched/rename/delete/thumbnail recovery. | Stable identity, confirmation, single busy owner, collision validation, terminal feedback and route-safe focus. | Aligned. Rename/delete/thumbnail native work is bounded, late completions are suppressed and exit cancels callback ownership (product/storage/mutation contracts). |
| C6D-05 | Sources browse desktop/phone folders and recover from unavailable routes. | Bounded request generations, cached/live/offline distinction, nested navigation, paging/search, retry and compatibility state. | Aligned. Roster/catalog/path/probe/hash requests time out and reject stale results; phone URLs and desktop source/path forms remain distinct. |
| C6D-06 | Unsupported media can play original or prepare/save a TV copy without losing intent. | Validated source-aware job, durable state, bounded start/poll/cancel, background handoff and idempotent recovery. | Aligned (preparation request/lifecycle contracts). |
| C6D-07 | Page and player Up Next support play/reorder/remove/clear/previous/history. | Normalized stable references, disabled boundaries, availability recovery and focus continuity after every mutation. | Aligned. In-player entry chooses useful content; move retains exact action or same-row fallback; remove chooses a survivor; clear/empty selects Close; colon-bearing IDs parse from the final separator (Cycle 6 queue behavior test). |
| C6D-08 | Completion/repeat/failure preserves queue context. | Attempt-owned completion, cancelable countdown, unavailable retry/skip/remove and context-preserving title switch. | Aligned (queue completion/recovery contracts). |
| C6D-09 | Playback prioritizes video with a compact, discoverable transport. | One auto-hiding essential row; advanced options under More; visible D-pad hints and honest disabled actions. | Aligned. One canonical renderer has Previous, −10s, Play/Pause, +10s, Next, Up Next, More and Close; the hint names Timeline, Left/Right Seek and Select Play/Pause; no advanced base-row controls exist. |
| C6D-10 | Timeline, media-key and button seek never move selection unexpectedly or affect another title. | Action/timeline/menu focus identity, hidden-control fallback, attempt-scoped asynchronous completion and teardown settlement. | Aligned after Loop 2. Relative, timeline and Previous/restart callbacks require current `playbackId` plus `playing` before play/log/UI/timer effects; stale success/failure simulations are inert. |
| C6D-11 | More, Audio, Subtitles, Info and Queue unwind one layer per Back. | Named parent-aware hierarchy, current-value choices, disabled-option skip and exact parent focus. | Aligned. Audio/Subtitles/Info return to their matching Playback Options entry; More and Queue return to their base controls; media transport keys remain usable while a submenu is open. |
| C6D-12 | Audio tracks expose understandable selection and preferences. | Safe metadata labels, per-title/language preference, deterministic fallback and selection-error isolation. | Aligned (track preference/selection contracts). |
| C6D-13 | Subtitles support embedded/external/off, language/forced/CC, sync and remote caching. | Strict format/mapping validation, attempt-owned fetch, fallback, active-file protection, bounded cache and truthful partial clear. | Aligned. Cache filesystem lookup/deletion now shares bounded native ownership and exit invalidation (parser/mapping/cache/integration contracts). |
| C6D-14 | Media information aids diagnosis without invented values. | Named view with container/duration/codecs/resolution/frame rate/language/channels/rate and honest Unknown. | Aligned (`showPlayerInfoMenu`; parent return covered behaviorally). |
| C6D-15 | Resume, completion and return survive background/restart. | Timed/background checkpoints, completion clearing, exact route/context restoration and canceled stale countdowns. | Aligned (player lifecycle, queue and recents contracts). |
| C6D-16 | Playback stalls/failures are bounded and recoverable. | Attempt-scoped prepare/buffer watchdogs, classified cause, Retry/Back/Prepare/Network actions and single resource settlement. | Aligned (watchdog/recovery tests). |
| C6D-17 | System transfers reject files that do not fit and remain explainable. | Capacity reservation, immutable destination, FIFO ownership, progress/rate/ETA, verification and canonical terminal retry/cancel. | Aligned after native settlement and lifecycle fixes. Capacity/admission/file verification are bounded; Exit explicitly cancels and releases an admission before it can start a background download (transfer admission/professional contracts). |
| C6D-18 | Direct transfers resume accurately after interruption. | Fingerprinted checkpoints, exact offsets, chunk/integrity bounds, deletion exclusion, reconnect and retention cleanup. | Aligned. Capacity, partial-file lookup/delete and final rename are bounded and callback ownership is canceled on Exit (direct-resume behavioral/contracts). |
| C6D-19 | Storage and bulk management provide safe cleanup and movement. | Serialized per-root inventory/reservations, disconnected gating, projected selection, collision/capacity validation and partial-failure detail. | Aligned. Inventory and delete/copy/move operations have finite exactly-once settlement; lifecycle cancellation prevents a terminal callback from mutating the closing app (storage availability/destination/operation contracts). |
| C6D-20 | Devices and connectivity show who is connected and recover predictably. | Validated live/cached/offline roster, bounded refresh, endpoint validation, old-route invalidation and socket/peer ownership. | Aligned (multi-sender/device/connectivity contracts). |
| C6D-21 | Network health and settings expose reversible, bounded controls. | One-shot RTT/throughput/headroom, timeout/retry, guarded playback/cache/endpoint preferences and deterministic focus. | Aligned (network/product/connectivity/cache contracts). |
| C6D-22 | Every frontend, source/API, transfer, playback, storage and backend-facing event is consistently traceable without leaking sensitive data. | One structured envelope/root, ISO time, severity, correlation/request/attempt IDs, component/route/operation, bounded sanitized details/error, legacy migration, global failures and bounded noise. | **P1 fixed.** Object keys, query credentials and Bearer values were redacted, but free-form quoted JSON secrets with spaces, full Cookie/Auth headers, URL user-info and labeled personal identifiers could retain fragments. Impact: error/log strings could persist sensitive values. Root: token-oriented whitespace-delimited regexes did not cover whole structured-string representations. The shared sanitizer now redacts entire header lines, quoted/unquoted assignments, credential query fields, URL user-info and email forms before bounds/persistence/console/upload (`js/structured-logging.js`; adversarial structured-logging test). |
| C6D-23 | Global D-pad/accessibility/feedback remains deterministic. | Named dialogs, enabled-only navigation, stable focus after async/rerender, semantic busy/progress/result and layer-first Back. | Aligned after player/queue fixes; physical-click sentinel, focus, async and accessibility contracts pass. |
| C6D-24 | Background/pagehide/exit checkpoints state and releases resources. | Generation invalidation, canceled timers/watchdogs, transfer checkpoint/pause, AVPlay/cache/socket/peer closure and inert late callbacks. | **P1 fixed in this formal pass.** Trigger: confirm Exit while native capacity/admission/filesystem/content work, device/preparation/dialog requests or the XHR network diagnostic is pending. Impact: a completion during the 150 ms shutdown window could mutate UI/state; most critically, a late admission-capacity result could start a system download after Exit. Root: operations were individually bounded, but native cancellation handles were discarded and Exit invalidated only source/signaling generations. Native handles are now registered/removed centrally and canceled on Exit; device, preparation and dialog generations are invalidated; network XHR handlers detach and abort; pending admission receives terminal cancellation and releases its reservation; scan/retry/checkpoint/stall/log timers and the storage listener are cleared; visibility/startup callbacks are exit-gated (`js/app.js`; lifecycle behavioral/source contracts). |

## Platform limits

- Chapters and frame-accurate seek previews still require supplied metadata or
  a platform API beyond AVPlay's available chapter/frame extraction surface.
- A foreground packaged Tizen web app cannot be treated as a conventional
  always-on server independent of app lifecycle.
- Universal codec, HDR and removable-storage behavior remains dependent on
  firmware, hardware, content negotiation and physical acceptance testing.

## Final player discrepancy re-audit

The audit renders the actual canonical `playerMarkup`, counts eight persistent
buttons and rejects Audio/Subtitles/Repeat/Speed/Aspect/Info in that function.
The timeline remains a ninth focusable slider rather than a peer button. D-pad
preview pauses only the originating player, commits after the bounded debounce,
retains timeline focus and restores play only when that attempt still owns
AVPlay. Media 412/417 preserves any live action or submenu option; hidden chrome
uses the appropriate fallback. Physical Play/Pause/Stop/Rewind/Fast-forward are
handled both in video and while menus are visible.

Up Next was repeated with empty, one-, two- and three-title queues, boundary
moves, first/middle/last removal, clear and colon-bearing IDs. No disabled action
receives focus. More was repeated through Audio, Subtitles and Info using Back,
successful selection, selection failure and Info's return button. Each Back
removes one hierarchy layer and restores the exact parent where it still exists.

## Final structured-logging discrepancy re-audit

All existing domain events still flow through `logEvent`/`playbackLog`; there is
one queue append and one collector POST root. The schema carries timestamp,
severity, correlation/request/attempt, component, route, operation, details and
error, while compatibility aliases support older viewer/collector consumers.
Fifteen components cover UI, sources/devices/network, preparation, transfer,
playback/queue, library/storage, connectivity, signaling/WebRTC and app
lifecycle. Persisted legacy records are re-enveloped and immediately rewritten
before display or upload. A missing logging module fails closed to metadata plus
redacted error rather than raw context.

Adversarial tests now cover nested snake/camel credential keys, query values,
Bearer/Basic and complete Auth/Cookie header lines, quoted JSON, unquoted values
with spaces, URL user-info, email/labeled identity, errors/stacks, cycles, deep,
wide and long payloads. Correlation priority and stable dedup across object key
order are deterministic. Identical WARN/ERROR events within two seconds and UI
activation within 300 ms are suppressed; both indexes age and hard-cap. Window
errors and unhandled rejections retain Error objects but enter the same sanitizer
root. The only direct-console failsafe is local diagnostic persistence failure,
which emits only the internal key and error class to avoid recursive logging.

## Final lifecycle discrepancy re-audit

The fresh pass traced every asynchronous owner through confirmed Exit rather
than assuming the process would disappear immediately. Native storage wrappers
returned cancellation handles but no caller retained them. Device refresh,
preparation and source-dialog generations also remained authoritative, and the
active XHR network diagnostic retained live handlers. Two process intervals,
the diagnostic upload interval/retry and storage-change listener were not owned
by shutdown. A capacity callback could therefore enter transfer admission and
start a system download after `appExiting` became true.

Native handles now enter one pending registry and remove themselves on success,
failure, timeout or cancellation. Exit cancels the registry before any late
callback can act, aborts and detaches the network diagnostic, invalidates every
request/dialog/preparation generation, and cancels/releases a pending transfer
admission with an explicit terminal sender state. It also clears scan, resume,
stall and logging timers and unregisters the storage listener. Visibility and
delayed startup work are exit-gated. Behavioral tests cancel a withheld native
operation and then deliver late success, failure and timeout; all remain inert.
The diagnostic test verifies every handler is detached before XHR abort.

## Mandatory post-fix re-audit

The first redaction expansion covered quoted values and headers. The immediate
fresh pass added URL user-info, credential/personal query parameters, camelCase
keys and generic email forms, then verified that no injected raw value survived
the serialized envelope. Ordering matters: full Auth/Cookie header lines and
URL user-info are removed before narrower Bearer/query/assignment patterns, and
bounds apply after redaction. This prevents truncation from preserving the first
half of a secret.

The adjacent audit confirmed legacy migration persists the sanitized queue at
startup, collector health stores a sanitized bounded message, console output
uses sanitized envelope data, and the persistence-failure fallback never prints
the failed value/message/stack. Player, queue, source/preparation, transfer,
storage, device/connectivity, diagnostics and lifecycle behavior was then
retested.

The lifecycle fix was then audited outward from Exit: native success/failure,
timeout, synchronous exceptions, capacity/admission release, device and source
fetch generations, preparation start/poll/cancel, scan continuation, thumbnail
indexing, network diagnostics, logging retry/interval, visibility resume,
storage-change notification, AVPlay/watchdogs, direct transfer, signaling and
the final delayed startup callback. Pagehide intentionally checkpoints without
canceling foreground work because the same app instance may resume; confirmed
Exit performs the terminal invalidation. The second complete 24-feature pass
found no further material offline discrepancy.

## Verification

- `for f in js/*.js; do node --check "$f"; done` passes all 7/7 current
  JavaScript files on both stable final gates.
- Structured logging tests pass schema, correlation, legacy aliases, recursive
  redaction/bounds/cycles, adversarial free-form strings, stable/hard-capped
  deduplication and both global failure channels.
- Player tests pass one canonical renderer, eight essential buttons, timeline/
  action/menu/hidden focus, stale seek callbacks, submenu unwind and queue
  entry/reorder/remove/clear/boundary behavior.
- Focused source/preparation, transfer, subtitle, storage, connectivity,
  diagnostics, click delegation, watchdog and lifecycle regressions pass.
- Lifecycle tests cover native registry cancellation, post-cancel late callback
  suppression, diagnostic XHR detach/abort, generation invalidation, pending
  admission release, timer/listener cleanup and exit-gated delayed work.
- `for f in webUnitTest/*.test.js; do node "$f"; done` passes all 44/44 test
  files on both stable final gates. The source/test mtime-manifest hash remained
  `fce35355ce2a5745a6ca38f2d1f86400779966e3cc9a0f9bea2c47a0d5d98950`
  before, between and after the two passes.
- No TV, phone, LAN, USB, deployment target or external service was contacted.

This worker completes Cycle 6 / Loop 3 and the final TV audit only. The primary
orchestrator retains ownership of reconciliation and any later deployment.
