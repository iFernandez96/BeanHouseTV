# Cycle 2 / Loop 3 — TV intended/professional/current discrepancy audit

Date: 2026-07-15  
Scope: `<tv-project>`, offline television application only  
Authority: `<private-development-notes>`, current source/tests, prior
Cycle 2 matrices, and `<private-development-notes>`

Each feature was reconciled from intended behavior to the relevant mature
local-media TV pattern and then to the exact current implementation. Security-
only concerns and platform-impossible behavior are excluded. Physical hardware
acceptance is not claimed.

| ID | Intended feature | Professional/current comparison | Severity / impact / root cause | Resolution and exact evidence |
|---|---|---|---|---|
| C2L3-01 | Startup and durable application state | Every persisted collection must tolerate invalid JSON, wrong root type, and malformed nested records. Root normalization existed, but null/primitive values inside device, archive, playback-state, partial, receipt, retry, and track maps could still be dereferenced. | P1 — one nested corrupt record could crash startup, scanning, resume, direct cleanup, or track selection. Root cause: object-map containers were validated without validating their values. | Resolved with `plainObjectMap` normalization before every consumer (`js/app.js:18-52`); focused Loop 3 contract. |
| C2L3-02 | Home/Continue Watching/recents | Durable local/remote cards preserve artwork, identity, progress, availability, and fallback art. | Aligned; storage/source disappearance is explicit. | Existing Home/product-parity coverage. |
| C2L3-03 | Library discovery and browse state | Incremental scans, paging, search, sorts and direct facets are implemented. “Clear search and filters” cleared query only in memory and facets in a separate capture listener, so the prior query returned after restart. | P2 — an action labeled Clear was not durable or atomic. Root cause: incomplete persistence in the clear handler. | Resolved by resetting and persisting query/filter/source/folder together in `bindActions` (`js/app.js:194`); Loop 3 contract. |
| C2L3-04 | Details and local file management | Play/resume/restart, identity-safe rename/delete, favorite/watched, queue actions, preview retry and unavailable-storage gating match the intended behavior. | Aligned. | Details, storage-availability, queue, and parity tests. |
| C2L3-05 | Source discovery/browse/search | Root refresh, request generations, loading/error/retry, nested navigation, recursive search, paging and empty states are explicit. | Aligned. | `loadSources`, `loadSourcePath`, source-search contracts. |
| C2L3-06 | Compatibility and preparation | Direct/remux/transcode/unsupported/unknown decisions, original fallback, durable background preparation, cancellation and retry are explicit. | Aligned. | Compatibility and preparation suites. |
| C2L3-07 | Durable Up Next screen | Current/upcoming/history, play-now promotion, reorder/remove/clear, repeat and unavailable recovery are D-pad operable and restart-safe. | Aligned. | Playback queue state/contracts. |
| C2L3-08 | In-player queue | Essential queue controls are available without leaving playback and preserve durable queue identity. | Aligned. | `showPlayerQueueMenu`; queue contracts. |
| C2L3-09 | Core AVPlay viewer | Prepare/buffer states, play/pause, seek/timeline, speed, aspect, media keys, auto-hide and Close are bounded and state-aware. | Aligned within AVPlay constraints. | Playback watchdog/player contracts. |
| C2L3-10 | Audio/subtitles | Selected-track labels, per-title/language preferences, Off, remote sidecar cache and sync adjustment isolate failures. | Aligned; physical subtitle-format acceptance remains hardware debt. | Track and subtitle cache/integration tests. |
| C2L3-11 | Player information | Selected audio and known video telemetry are presented with honest Unknown fallbacks. | Aligned. | Player-info parity contract. |
| C2L3-12 | Resume/completion/lifecycle | Timed/background checkpoints, natural completion, replay/return, queue countdown and cancellation are implemented. | Aligned. | Player/lifecycle/queue contracts. |
| C2L3-13 | Playback failure recovery | Attempt-scoped watchdogs, Retry/Back, network diagnostics, preparation and queue recovery are actionable. | Aligned. | Watchdog and preparation coverage. |
| C2L3-14 | Tizen system-download delivery | Admission, reserve, destination locking, pause/resume/cancel/retry, recovery and verification are present. Terminal history/status omitted destination/path on completion and cancellation. | P2 — TV history and sender acknowledgements could not state where a system delivery landed/targeted. Root cause: terminal metadata was discarded before `transfer` was cleared. | Resolved by capturing destination/path once and carrying them through logs, pending terminal status, history and saved source (`js/app.js:296`); transfer/Loop 3 tests. |
| C2L3-15 | Direct WebRTC delivery | v1/v2 capacity, progress, cancel, checkpoint, integrity, history and terminal logging are present. Replayed v2 receipts omitted the original path/destination unlike first completion. | P2 — idempotent retry produced a weaker sender contract. Root cause: receipt replay selected only name/size/hash fields. | Resolved by deriving and returning stored path/destination from the durable receipt (`js/app.js:492`); Loop 3 contract and transfer regression. |
| C2L3-16 | Transfers screen/history | Active phase/progress/rate/ETA, controls, durable queue, resumable partial inventory and bounded history are implemented. | Aligned after C2L3-14/15 terminal metadata fixes. | Transfer admission/parity tests. |
| C2L3-17 | Storage inventory/destination | Serialized authoritative inventory, per-root capacity, unavailable destination warnings and refresh are implemented. | Aligned; USB acceptance remains physical debt. | Storage destination/availability and Cycle 2 robustness tests. |
| C2L3-18 | Bulk storage management | Selection, projected reclaim, collision-safe copy/move/delete, semantic progress, disabled busy controls and route-safe completion are present. | Aligned. | Storage parity/robustness contracts. |
| C2L3-19 | Connected Devices | A mature roster distinguishes loading, genuine empty, fetch failure, cached/offline rows and stale responses. Current fetch showed an empty roster for failures, had no loading feedback, and overlapping refreshes could apply out of order. | P1 — users could mistake service failure for no devices, and an older response could overwrite a newer roster. Root cause: no device request generation or explicit async state. | Resolved with `deviceRequestId`, loading/error state, disabled refresh, cached-row preservation and stale-response rejection (`js/app.js:4,145,195,198`); Loop 3 contract. |
| C2L3-20 | Settings/connectivity | Playback toggles and validated editable/reset desktop route reconnect all dependent services. | Aligned. | Connectivity configuration tests. |
| C2L3-21 | Network Health | Route-aware persisted RTT/throughput/title-headroom test has running/success/error/restart-interrupted states. | Aligned. | Product-parity and Cycle 2 robustness tests. |
| C2L3-22 | Structured diagnostics | A professional durable queue must not turn a successful collector response into a false collector failure because local persistence throws. Diagnostic queue/health and pending terminal JSON paths still bypassed guarded persistence. | P1 — quota failure could misclassify upload health, leave controls misleading, or interrupt terminal acknowledgement bookkeeping. Root cause: legacy raw JSON writes remained outside `safeStoreJson`. | Resolved with guarded queue/health/upload/pending-terminal/telemetry persistence and malformed pending filtering (`js/app.js:75-91,449-450,552`); Loop 3 contract. |
| C2L3-23 | D-pad/accessibility/feedback | Spatial focus, restoration, named dialogs, semantic progress, live status, reduced motion and disabled inert work are implemented. | Aligned. | Professional/Cycle 2 contracts and CSS. |
| C2L3-24 | Back/background/exit | Back unwinds modal/detail/source/route; Home confirms exit; playback/direct work checkpoint and owned resources close predictably. | Aligned. | Lifecycle source contract. |
| C2L3-C1 | Chapters/frame previews | AVPlay provides neither chapter inventory nor frame-at-time extraction. | Excluded platform constraint. | `docs/avplay-capabilities.md`. |
| C2L3-C2 | Always-on TV server/background direct receiver | Tizen web apps cannot host the requested conventional background server. | Excluded platform constraint. | Durable development reference. |
| C2L3-C3 | Universal codec/HDR/storage guarantee | Firmware, content and removable hardware vary; probe/preparation and physical acceptance are required. | Excluded platform/content variability. | Compatibility and storage documentation. |

## Implementation result and mandatory post-fix re-audit

The actionable set was C2L3-01, C2L3-03, C2L3-14, C2L3-15, C2L3-19 and
C2L3-22. All are resolved above. The fresh post-fix pass repeated the full
requirement → professional pattern → current implementation mapping across all
24 features and three excluded constraints. It found and corrected two
adjacent consistency issues before closure:

1. Device refresh completion rendered the same route (which already preserves
   the focused control) and then called `focusFirst`, overriding that preserved
   focus and jumping a user who had moved during the request. The redundant
   focus reset was removed; success and error renders now retain the current
   control when it still exists.
2. Library Clear had both the new complete handler and an older capture-phase
   facet reset. The older listener was removed so one handler owns the full
   query/filter/source/folder transition and persistence.

The re-audit then found no remaining material offline TV discrepancy. The
documented platform/content constraints and physical hardware acceptance debt
remain unchanged.

## Verification record

- `node --check js/app.js` passed.
- Focused Loop 3, transfer-admission, device-registry, professional-parity, and
  prior robustness contracts passed after implementation and again after the
  post-fix correction.
- The complete fail-fast offline TV regression passed all 24/24
  `webUnitTest/*.test.js` files.
- No device, phone, LAN, USB, deployment target, or external service was
  contacted by this cycle.
