# Cycle 3 / Loop 1 — TV professional parity audit

Date: 2026-07-15  
Scope: latest `<tv-project>` tree, offline TV app only  
Authority: original requirements in `<private-development-notes>`,
prior completed audit matrices, current implementation/tests, and
`<private-development-notes>`

The comparison covers every intended TV feature against mature local-media TV
application behavior. Security-only work, unsupported platform behavior, and
claims requiring physical hardware are excluded from the fix queue.

| ID | Feature / professional pattern | Latest implementation comparison | Severity, impact, root cause | Resolution / exact evidence |
|---|---|---|---|---|
| C3TV-01 | Home resume and recent discovery | Local/remote Continue Watching and recent cards preserve artwork, progress, durable identity, availability and fallback art. | Aligned. | Home/product-parity tests. |
| C3TV-02 | Incremental internal/USB discovery | Recursive bounded checkpoints, cancel/resume, failure retention and UI yielding are implemented. | Aligned; hardware acceptance only. | Scan/storage tests. |
| C3TV-03 | Professional Library browse | Search, filters, source/folder facets, stable sorts, paging and bulk playback exist. Filter and Sort still required repeated cycling while facets had direct selection. | P2 — a D-pad user could overshoot and repeat clicks to reach a known option. Root cause: legacy cycle handlers remained after direct facet work. | Resolved with named, scrollable `showLibraryViewMenu` dialogs and selected-state direct choices for filter/sort (`js/app.js:159-161,194`); Cycle 3 contract. |
| C3TV-04 | Details/file management | Resume/restart, favorite/watched, preview retry, queue actions, identity-safe rename/delete and unavailable-drive gating are present. | Aligned. | Details/storage/queue parity coverage. |
| C3TV-05 | Connected source discovery | Root refresh, loading/error/retry, stale-request rejection, nested browse/search/paging and offline states are explicit. | Aligned. | Source search and prior robustness contracts. |
| C3TV-06 | Compatibility/preparation | Five compatibility outcomes, explicit original fallback, durable preparation, progress, retry/cancel and play/save handoff are implemented. | Aligned. | Compatibility/preparation tests. |
| C3TV-07 | Durable Up Next screen | Current/upcoming/history, promotion, reorder/remove/clear, previous/next/repeat and unavailable recovery survive restart. | Aligned. | Queue state/contracts. |
| C3TV-08 | In-player queue | Play now, reorder, remove and clear remain accessible during playback without losing queue identity/context. | Aligned. | Player queue contract. |
| C3TV-09 | Core player controls | Bounded prepare/buffer, D-pad timeline, seek acceleration, play/pause, speed, aspect, hardware keys and honest disabled track controls are implemented. | Aligned within AVPlay capabilities. | Player/watchdog/track tests. |
| C3TV-10 | Audio/subtitles | Per-title audio/subtitle/off/sync preferences, external sidecar cache and isolated failures are present. | Aligned; physical format acceptance only. | Track and subtitle cache/integration suites. |
| C3TV-11 | Player information | Selected audio and captured video telemetry are shown with honest Unknown values. | Aligned. | Player-info parity contract. |
| C3TV-12 | Resume/completion/return | Timed/background checkpoints, natural completion, exact return context, replay and cancelable queue countdown are implemented. | Aligned. | Playback/lifecycle contracts. |
| C3TV-13 | Playback recovery | Attempt-scoped watchdogs, Retry/Back, network health, compatible-copy preparation and queue recovery are actionable. | Aligned. | Watchdog/preparation tests. |
| C3TV-14 | System download transfers | Capacity/reserve, immutable destination, durable queue, controls, restart recovery and exact verification are implemented. Queued/admission cancellation wrote free-form history states and omitted destination. | P2 — history filters/triage could not rely on Completed/Failed/Canceled, and target storage was lost. Root cause: explanatory text was stored in `state`. | Resolved: canonical `Canceled` state plus separate message/destination for both admission and queued cancellation (`js/app.js:289`); Cycle 3 contract/transfer tests. |
| C3TV-15 | Direct WebRTC fallback and cross-transport queue ownership | Direct v1/v2 has capacity, progress, cancel, checkpoint, integrity and terminal reporting. Success, failure, cancellation, or resumable pause cleared the active slot but did not restart system offers already queued behind it. | P1 — an accepted waiting transfer could remain stuck indefinitely until another unrelated event called `startNextTransfer`. Root cause: only system-transfer terminal paths released the FIFO. | Resolved by scheduling `startNextTransfer` after legacy/v2 success, abort/cancel and resumable pause; the queue starter now refuses work during orderly exit (`js/app.js:288,483,490,494,496`); Cycle 3 contract and transfer regression. |
| C3TV-16 | Transfers screen/history | Active progress/rate/ETA, controls, queue order, partial inventory and scrollable bounded history are explicit. | Aligned after C3TV-14/15. | Transfer and prior parity tests. |
| C3TV-17 | Storage inventory/destination | Serialized authoritative reads, per-root capacity, persistent selected destination and disconnected warnings are implemented. | Aligned; USB hardware debt only. | Storage tests. |
| C3TV-18 | Bulk storage management | Selection, projected reclaim, collision-safe operations, semantic progress, disabled busy controls and route-safe terminal feedback are present. | Aligned. | Storage parity/robustness tests. |
| C3TV-19 | Devices | Explicit loading/error/empty/cached states, request authority, live identity and Browse are implemented. | Aligned. | Device registry and Cycle 2 Loop 3 tests. |
| C3TV-20 | Settings/connectivity | Playback toggles and validated editable/reset desktop route reconnect dependent services. | Aligned. | Connectivity tests. |
| C3TV-21 | Network Health | Persisted route-aware running/success/error/interrupted states expose RTT, throughput and title headroom. | Aligned. | Product-parity/robustness tests. |
| C3TV-22 | Diagnostics and triage | Durable bounded structured logs, retry health and view/send/clear controls exist. Manual Send rendered no busy state and gave no success/failure result. | P2 — repeated activation was possible and users could not tell whether the requested upload completed. Root cause: `logFlushBusy` was not reflected in Settings and manual intent was not tracked through async batches. | Resolved with `logManualSend`, disabled `Sending…`/`aria-busy`, terminal success/error toast, retained retry queue and safe clear (`js/app.js:8,91-92,164,197`); Cycle 3 contract. |
| C3TV-23 | D-pad/accessibility/feedback | Spatial focus/restoration, named dialogs, semantic/live progress, reduced motion and inert disabled controls are implemented. | Aligned after C3TV-03/22. | Professional/Cycle 2/Cycle 3 contracts. |
| C3TV-24 | Back/background/exit | Back unwinds modal/detail/source/route; Home confirms exit; state checkpoints and owned resources close predictably. | Aligned. | Lifecycle contract; C3TV-15 exit guard. |
| C3TV-C1 | Chapters/frame seek previews | AVPlay lacks chapter inventory and frame-at-time extraction. | Excluded platform constraint. | `docs/avplay-capabilities.md`. |
| C3TV-C2 | Always-on TV server/background receiver | A Tizen web app cannot host the requested conventional always-on service. | Excluded platform constraint. | Durable development reference. |
| C3TV-C3 | Universal codec/HDR/removable-storage guarantee | Firmware/content/hardware variability requires probing, preparation and physical acceptance. | Excluded platform/content variability. | Compatibility/storage documentation. |

## Implementation result and mandatory post-fix re-audit

The actionable set is C3TV-03, C3TV-14, C3TV-15 and C3TV-22. All four root
causes are implemented above. The mandatory fresh post-fix audit repeated all
24 feature comparisons and the three excluded constraints. It found one
adjacent ordering discrepancy: the first direct-abort queue release scheduled
the next admission immediately after asking Tizen to delete the failed partial.
A large partial could therefore still reduce reported free capacity when the
next offer was checked and cause a false rejection. Abort/cancel now removes
the durable checkpoint immediately but waits for the asynchronous file cleanup
callback before scheduling `startNextTransfer`. The exit guard remains in the
queue starter. Focused and full tests passed after this correction, and no
further material offline TV parity discrepancy remained.

## Verification and remaining-cycle reconciliation

- `node --check js/app.js` passed.
- Dedicated Cycle 3, transfer-admission, prior parity, discrepancy and
  professional contracts passed before and after the post-fix correction.
- The complete fail-fast offline regression passed all 25/25
  `webUnitTest/*.test.js` files.
- No TV, phone, LAN, USB, deployment target or external service was contacted.

This worker completes only Cycle 3 / Loop 1. It does not imply that later
program cycles are complete; the primary orchestrator retains ownership of
dispatching and reconciling every remaining cycle/loop.
