# Cycle 3 / Loop 3 — TV intended/professional/current discrepancy audit

Date: 2026-07-15  
Scope: latest `<tv-project>` tree, offline television app only  
Authority: `<private-development-notes>`, current source/tests, prior
completed matrices, and `<private-development-notes>`

Each row reconciles the intended behavior, the mature local-media TV pattern,
and the exact current implementation. Security-only work, unsupported platform
behavior, and claims requiring a TV, phone, LAN, USB or deployment target are
excluded.

| ID | Intended feature | Professional/current comparison | Severity / impact / root cause | Resolution and exact evidence |
|---|---|---|---|---|
| C3D-01 | Home resume and remote recents | A durable phone recent must follow the phone's current advertised serving route, not the address captured when first played. Current records retained the old URL. | **P1** — changing between LAN/VPN routes made a valid recent fail despite the phone being online. Root: persisted transport address was treated as durable identity. | Fixed with source-ID/document-ID reconstruction through `phoneSourceOrigin`, `phoneMediaUrl`, and `mediaFromRemoteRecent` (`js/app.js:111-115`). |
| C3D-02 | Incremental internal/USB discovery | Checkpoint generations, bounded traversal, cancellation, retained failures and archive reconciliation match intended professional recovery. | Aligned; physical-drive acceptance excluded. | Scan/storage contracts. |
| C3D-03 | Library browse/search/facets | Persistent query/direct filter-sort/facets, paging, bulk play and explicit empty states match intended operation. | Aligned. | Library and parity contracts. |
| C3D-04 | Details and local file management | Resume/restart, favorite/watched, queue actions, identity-safe mutation and unavailable-storage feedback are complete. | Aligned. | Details/storage/queue contracts. |
| C3D-05 | Source discovery/browse/search | A currently open phone catalog remained populated with URLs from its prior origin after a realtime advertisement changed `catalogUrl`. | **P1** — cards appeared available but streamed from a dead route until manual refresh. Root: realtime identity updates refreshed cards but did not invalidate active catalog transport data. | Fixed: `updateSourceDevice` detects/logs route change and reloads the selected available catalog under request-generation authority (`js/app.js:262`). Missing-ID advertisements are rejected rather than synthesizing a device. |
| C3D-06 | Compatibility/preparation | Probe choices, direct fallback, durable background job, retry/cancel and prepared handoff meet intended behavior; restored jobs rebuild current desktop URLs. | Aligned. | Preparation/compatibility contracts; `playPreparedQueueCurrent`. |
| C3D-07 | Durable Up Next | Local identity recovery was robust, but phone queue references reused their persisted URL unless the same folder happened to be open. | **P1** — queue playback failed after phone route changes. Root: queue identity included a transient address. | Fixed: `resolveQueueRef` uses the latest device registry plus source/document identity to rebuild phone media URLs (`js/app.js:119`). |
| C3D-08 | In-player queue | Reorder/remove/clear/play-now preserve current playback and durable queue identity with D-pad focus. | Aligned after C3D-07 route resolution. | Player queue and queue-state contracts. |
| C3D-09 | Core AVPlay viewer | Bounded prepare/buffer, timeline, media keys, speed/aspect and terminal cleanup match intended behavior within AVPlay. | Aligned. | Watchdog/player contracts. |
| C3D-10 | Audio/subtitles | Persisted phone sidecars retained their old serving origin even when the media URL could be refreshed. | **P1** — video could play while subtitle selection failed after route change. Root: sidecar transport URLs were persisted as identity. | Fixed: `refreshPhoneSubtitles` rebases remote sidecars while preserving an already cached local playback path (`js/app.js:112-115,119`). |
| C3D-11 | Player information | Known track/video fields and honest Unknown fallbacks match intended diagnostic display. | Aligned. | Player-info contract. |
| C3D-12 | Resume/completion/return | Timed/background checkpoints, natural completion, exact return context and queue countdown are durable. | Aligned. | Lifecycle/queue coverage. |
| C3D-13 | Playback failure recovery | Attempt-scoped retry/back, classified error detail, preparation and network actions are complete. | Aligned. | Playback watchdog/preparation coverage. |
| C3D-14 | System download delivery | Admission, reserve, destination lock, pause/resume/cancel/retry, integrity and terminal metadata are complete. | Aligned. | Transfer admission/parity contracts. |
| C3D-15 | Direct resumable delivery | User deletion of a saved checkpoint immediately claimed success while the asynchronous filesystem deletion could still fail. | **P1** — UI/history could claim space was reclaimed while the partial remained; repeated activation or a simultaneous resume could race cleanup. Root: durable state and UI were cleared before filesystem outcome. | Fixed with error-aware `removePartialFile`, `deleteSavedDirectPartial`, one-shot busy state, modal ownership, explicit failure recovery and a deletion-in-flight resume rejection (`js/app.js:13,140,303,499,504-505`). |
| C3D-16 | Transfers screen/history | Active/queued/partial/history states and actions match professional behavior after saved-checkpoint deletion now reports the actual terminal outcome. | Aligned after C3D-15. | Transfer and Cycle 3 contract coverage. |
| C3D-17 | Storage inventory/destination | Serialized authoritative reads, capacity per root and disconnected warnings match intended behavior. | Aligned; USB hardware validation excluded. | Storage tests. |
| C3D-18 | Bulk storage management | Selection, projected reclaim, capacity/collision checks, semantic progress and partial-failure reporting are complete. | Aligned. | Storage parity/robustness coverage. |
| C3D-19 | Connected Devices | An ID-less realtime source advertisement defaulted to legacy `phone`, creating a phantom row and merging unrelated state. | **P2** — connected-device truth could be wrong and Browse could target stale metadata. Root: backward compatibility was applied to malformed live events instead of only migrated persisted data. | Fixed: live events require an explicit ID and log `source_advertisement_ignored`; real legacy ID `phone` remains supported (`js/app.js:262`). |
| C3D-20 | Settings/connectivity | Validated route editing/reset reconnects dependent services and invalidates stale requests. | Aligned. | Connectivity contracts. |
| C3D-21 | Network Health | Route-aware one-shot persisted RTT/throughput assessment has honest running/success/error/interrupted states. | Aligned. | Product parity and C3/L2 coverage. |
| C3D-22 | Diagnostics/triage | Bounded durable structured logs, retry health and manual send feedback cover every new route/deletion terminal path. | Aligned after C3D-05/15/19 logging. | Diagnostics contracts. |
| C3D-23 | D-pad/accessibility/feedback | Named dialogs, focus restoration, live status, inert busy controls and route-safe toasts cover all actionable paths. | Aligned after C3D-15. | Professional/Cycle 3 contracts. |
| C3D-24 | Back/background/exit | Back unwinds modal/detail/source/route and late deletion callbacks cannot replace a route they no longer own. | Aligned after C3D-15. | Lifecycle source contract. |
| C3D-C1 | Chapters/frame previews | AVPlay does not expose chapter inventory or frame-at-time extraction. | Excluded platform constraint. | `docs/avplay-capabilities.md`. |
| C3D-C2 | Always-on TV server/background receiver | A Tizen web app cannot host the requested conventional always-on service. | Excluded platform constraint. | Durable development reference. |
| C3D-C3 | Universal codec/HDR/removable-storage guarantee | Firmware, media and storage hardware vary; probe/preparation and physical acceptance are required. | Excluded platform/content variability. | Compatibility/storage documentation. |

## Implementation result and mandatory post-fix re-audit

The actionable set is C3D-01, C3D-05, C3D-07, C3D-10, C3D-15 and C3D-19.
All share three corrected roots: transient phone transport addresses had been
persisted as durable identity, saved-checkpoint cleanup had been reported before
its filesystem result, and legacy ID compatibility was applied to malformed
live events.

The mandatory fresh pass repeated all 24 intended/professional/current rows and
three constraints. It found two adjacent cases and corrected both: an active
phone catalog now reloads as soon as its advertised origin changes, and a v2
resume attempt is rejected while manual deletion owns that checkpoint. The
prepared-queue path was also traced and already reconstructs the current
desktop route in `playPreparedQueueCurrent`; no duplicate change was needed.
The second pass found no further material offline TV discrepancy.

## Verification

- `node --check js/app.js` passed.
- Dedicated route-rebinding, live-identity and checkpoint-deletion contracts
  passed with focused source, subtitle, queue, transfer and lifecycle tests.
- The complete fail-fast offline `webUnitTest/*.test.js` suite passed 27/27.
- A final quiet syntax and full-suite pass also passed.
- No TV, phone, LAN, USB, deployment target or external service was contacted.

This worker completes Cycle 3 / Loop 3 only. The primary orchestrator retains
ownership of later cycle/loop dispatch and reconciliation.
