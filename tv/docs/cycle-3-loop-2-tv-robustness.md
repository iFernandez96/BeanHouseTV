# Cycle 3 / Loop 2 — TV per-feature robustness audit

Date: 2026-07-15  
Scope: latest `<tv-project>` tree, offline TV app only  
Method: each intended TV feature was checked for invalid state, async races,
lifecycle ownership, persistence recovery, focus/accessibility and honest
terminal feedback. Security-only work, platform-impossible behavior and claims
requiring a TV, LAN, USB or deployment target are excluded.

| ID | Feature | Robustness result | Severity, root cause and resolution |
|---|---|---|---|
| C3R-01 | Home / Continue Watching | Durable local and remote identities, unavailable-source labels, bounded recents and resume state recover cleanly. | Aligned; existing product-parity and availability contracts. |
| C3R-02 | Internal/USB discovery | Incremental checkpoints, cancellation, scan-generation authority and retained failures prevent stale callbacks or lost progress. | Aligned; physical-drive acceptance remains external. |
| C3R-03 | Library browse/search/filter/sort | Empty, loading, unavailable and paged states are explicit; direct menus retain selected state and focus. | Aligned. |
| C3R-04 | Details, rename and delete | Filesystem callbacks could complete after Back/navigation and duplicate activations could issue multiple mutations. | **P1 fixed.** Rename/delete now have one-shot busy state, inert controls, live progress, modal ownership checks, durable identity updates and route-safe toast/error outcomes (`js/app.js:209,261`). |
| C3R-05 | Sources and Devices | JSON service boundaries assumed arrays/objects; malformed rosters/catalog entries could throw during iteration, while a failed refresh with cached cards was silent. | **P1 fixed.** All roster/catalog boundaries validate/filter shape; stale request authority remains intact; malformed responses produce explicit errors, structured logs and a last-known-data toast (`js/app.js:202,252-260`). |
| C3R-06 | Compatibility/preparation | Explicit compatibility states, cancel/retry, durable preparation identity and stale-job rejection cover interruption and restart. | Aligned. |
| C3R-07 | Durable Up Next | Normalization, deduplication, bounded history, persistence failure handling and unavailable-drive checks protect queue recovery. | Aligned. |
| C3R-08 | In-player queue | Menu mutations preserve current playback identity, restore actionable focus and reject unavailable items. | Aligned. |
| C3R-09 | Core player lifecycle | Attempt-scoped prepare/buffer watchdogs, terminal cleanup, route restoration and exact player state prevent late-callback corruption. | Aligned. |
| C3R-10 | Audio/subtitles | Restored queue/recent/catalog subtitle objects were trusted and malformed sidecars could reach player preference/selection code. | **P1 fixed.** `normalizeExternalSubtitles` enforces object shape, a usable playback path, scalar defaults and a 12-track bound at persistence, catalog and player boundaries (`js/app.js:61-62,111-113,546`). |
| C3R-11 | Player information | Missing/invalid telemetry renders honest Unknown values; track metadata parsing is isolated and logged. | Aligned. |
| C3R-12 | Resume/completion/return | Timed and lifecycle checkpoints, watched thresholds, exact return context and cancelable autoplay survive interruption. | Aligned. |
| C3R-13 | Playback recovery | Retry is attempt scoped; failures classify codec/network/source/prepare and preserve queue context. | Aligned. |
| C3R-14 | System transfers | Capacity reserve, immutable destination, serialized admission, cancellation, durable history and terminal queue release cover races/restart. | Aligned after prior loops. |
| C3R-15 | Direct resumable transfers | Corrupt persisted partial/receipt records could bypass cleanup assumptions and poison resume/replay state. | **P1 fixed.** Startup/persistence validators enforce ID, digest, path/name, monotonic byte bounds and timestamps; corrupt/expired records are removed before admission (`js/app.js:489-495`). |
| C3R-16 | Transfers screen/history | Active, queued, partial and terminal states expose progress/actions; disabled controls and canonical terminal states prevent ambiguous feedback. | Aligned. |
| C3R-17 | Storage inventory/destination | Serialized reads, generation authority, disconnected-root state and reserve-aware capacity calculations protect stale storage callbacks. | Aligned; USB acceptance external. |
| C3R-18 | Bulk storage management | Snapshot selection, collision-safe targets, semantic progress, busy controls and route-safe completion cover partial failures/navigation. | Aligned. |
| C3R-19 | Device presence | Cached/offline/available semantics, snapshot filtering, request authority and live sender updates preserve identity without phantom cards. | Aligned after C3R-05. |
| C3R-20 | Settings/connectivity | Route validation, dependent request invalidation, reconnect, persistence and reset feedback avoid mixed-endpoint state. | Aligned. |
| C3R-21 | Network Health | Timeout/error/load handlers could all settle the same XHR, producing duplicate terminal logs and state changes. | **P2 fixed.** A request-local settlement guard makes success/failure mutually exclusive while retaining route authority and persisted results (`js/app.js:279`). |
| C3R-22 | Diagnostics | Bounded durable logs, retry/backoff health, manual-send busy state and terminal result make failures actionable. | Aligned; C3R-05 adds the missing source-roster failure event. |
| C3R-23 | D-pad/accessibility/feedback | Named dialogs, focus restoration, disabled busy controls, live statuses and route-safe toasts cover all new async paths. | Aligned after C3R-04/05. |
| C3R-24 | Back/background/exit | Back can dismiss mutations without letting late callbacks replace the new route; exit checkpoints and closes owned resources. | Aligned after C3R-04. |
| C3R-C1 | Chapters/frame previews | AVPlay does not expose the required chapter/frame extraction primitives. | Excluded platform constraint; `docs/avplay-capabilities.md`. |
| C3R-C2 | Always-on TV server/background receiver | A Tizen web app cannot provide the requested conventional always-on host service. | Excluded platform constraint. |
| C3R-C3 | Universal codec/HDR/removable-storage guarantee | Firmware, content and hardware variability require probing/preparation and physical acceptance. | Excluded platform/content variability. |

## Mandatory post-fix re-audit

The fresh pass repeated all 24 feature rows after the first implementation
batch. It found two adjacent gaps. First, recovery validation checked direct
receipt IDs but not partial IDs; the same protocol ID grammar is now applied to
both. Second, a failed source refresh retained cached cards but neither logged
the failure nor told the user that the cards were stale; it now emits
`source_roster_failed` and shows an explicit last-known-data toast. The second
pass found no further material offline TV robustness discrepancy.

## Verification

- `node --check js/app.js` passed.
- Dedicated malformed-boundary, async-ownership, persistence-recovery and
  one-shot-settlement contracts passed.
- Focused source, transfer, queue, track/subtitle, network and lifecycle
  regressions passed.
- The complete fail-fast offline `webUnitTest/*.test.js` suite passed 26/26.
- No TV, phone, LAN, USB, deployment target or external service was contacted.

This worker completes Cycle 3 / Loop 2 only. The primary orchestrator retains
ownership of later cycle/loop dispatch and reconciliation.
