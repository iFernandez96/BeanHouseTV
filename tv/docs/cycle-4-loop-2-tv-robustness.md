# Cycle 4 / Loop 2 — TV per-feature robustness audit

Date: 2026-07-15  
Scope: latest `<tv-project>` tree, offline TV app only  
Method: every intended feature was checked for invalid state, async races,
recovery, persistence failure, lifecycle ownership, focus/accessibility and
honest feedback. Security-only issues, unsupported platform behavior and
claims requiring hardware/services are excluded.

| ID | Feature | Robustness result | Severity, root cause and resolution |
|---|---|---|---|
| C4R-01 | Home / recents | Local and remote identity, phone route rebinding, availability and resume state recover predictably. | Aligned. |
| C4R-02 | Internal/USB discovery | Incremental generations, bounded checkpoints, cancellation, failure retention and yielding prevent stale or blocking scans. | Aligned; hardware acceptance excluded. |
| C4R-03 | Library view state | Query/filter/sort/source/folder selections changed in memory and then wrote directly to localStorage. A quota/runtime write exception could abort rendering/focus after the state had changed. | **P1 fixed.** All scalar view writes use `safeStoreText`; failure is contained and visibly warns that restart durability is uncertain (`js/app.js:21,167-169,208,215`). |
| C4R-04 | Details/file mutation | Rename/delete use one-shot busy state, callback ownership, durable identity updates, route-safe terminal feedback and focus recovery. | Aligned. |
| C4R-05 | Sources/Devices | Request generations, service-shape validation, active-route reload, cached failure disclosure and stable live identity cover overlap/recovery. | Aligned. |
| C4R-06 | Compatibility/preparation | Durable generation-scoped jobs, retry/cancel, poll bounds and handoff validation prevent stale completion. | Aligned. |
| C4R-07 | Durable Up Next/history | Queue JSON was guarded, but repeat-mode scalar persistence could throw inside player interaction; history replay/remove/clear otherwise use immutable normalized transitions. | **P2 fixed.** Repeat mode uses guarded scalar persistence (`js/app.js:584`); queue/history state remains guarded JSON. |
| C4R-08 | In-player queue | Mutation identity, menu reconstruction, disabled bounds, focus and current playback context are robust. | Aligned. |
| C4R-09 | Core player lifecycle | Attempt-scoped prepare/buffer watchdogs, one-shot cleanup and context restoration cover late callbacks/background transitions. | Aligned. |
| C4R-10 | Audio/subtitles | Preferred language, subtitle enablement and per-title selection logic were robust except direct scalar writes could interrupt a successful AVPlay track change. | **P1 fixed.** Language/subtitle scalar writes are guarded, so playback state remains authoritative and the durability warning is honest (`js/app.js:534-552,596`). |
| C4R-11 | Player information | Invalid metadata parsing is isolated/logged and Unknown values are honest. | Aligned. |
| C4R-12 | Resume/completion/return | Remote resume compatibility keys used direct scalar writes during checkpoints/completion; storage failure could escape a player callback. | **P1 fixed.** Remote position compatibility writes now use `safeStoreText`, preserving completion/return cleanup under quota failure (`js/app.js:580-581`). |
| C4R-13 | Playback recovery | Classified failures, Retry/Back, preparation and network actions remain attempt scoped and context preserving. | Aligned. |
| C4R-14 | System transfers | Serialized admission, capacity reserve, immutable destination, recovery, verification and terminal queue release cover races. | Aligned. |
| C4R-15 | Direct resumable transfers | Schema-pruned checkpoints, delete-vs-resume guard, accurate filesystem settlement and integrity cover restart/race cases. | Aligned. |
| C4R-16 | Transfers/history | Active/queued/partial/history states, retry metadata, canonical terminals and bounded persistence remain robust. | Aligned. |
| C4R-17 | Storage inventory/destination | Inventory reads are serialized, but destination and bulk-operation-target scalar writes could abort after selection changed. | **P1 fixed.** Both storage preferences use guarded scalar persistence and continue with explicit durability warning (`js/app.js:208,610`). |
| C4R-18 | Bulk storage management | Snapshot selection, busy controls, capacity/collision checks, semantic progress and partial-failure details are robust. | Aligned. |
| C4R-19 | Device presence | Loading/error/cached/live states, stale request rejection and malformed-event rejection preserve truthful identity. | Aligned. |
| C4R-20 | Settings/connectivity | Playback toggles and endpoint save/reset used raw scalar write/removal. Failure could leave controls, in-memory route and dependent reconnect half-transitioned. | **P1 fixed.** `safeStoreText`/`safeRemoveStored` contain failures, throttle an explicit restart-durability toast and allow the intended in-memory transition/reconnect to finish (`js/app.js:21-22,208,217-218`). |
| C4R-21 | Network Health | Request-local one-shot settlement, route authority and interrupted-state recovery prevent duplicate/stale results. | Aligned. |
| C4R-22 | Diagnostics | Bounded guarded JSON, backoff health, manual busy state and terminal result cover collector/persistence failures. | Aligned; guarded removals now give the same restart warning. |
| C4R-23 | D-pad/accessibility/feedback | Focus restoration, named dialogs, semantic progress and throttled persistence warning cover all changed controls. | Aligned after scalar persistence fix. |
| C4R-24 | Back/background/exit | Lifecycle checkpoints no longer risk escaping through raw scalar resume writes; modal/route/resource ownership remains explicit. | Aligned after C4R-12. |
| C4R-C1 | Chapters/frame previews | AVPlay lacks required chapter/frame extraction primitives. | Excluded platform constraint. |
| C4R-C2 | Always-on TV server/background receiver | A Tizen web app cannot provide the requested conventional host service. | Excluded platform constraint. |
| C4R-C3 | Universal codec/HDR/removable-storage guarantee | Firmware, media and hardware variability require probing/preparation and physical acceptance. | Excluded platform/content variability. |

## Mandatory post-fix re-audit

The actionable root crossed C4R-03, C4R-07, C4R-10, C4R-12, C4R-17 and
C4R-20: guarded JSON persistence had been completed in prior cycles, but 25
scalar `beamtv:*` writes still bypassed the guard. They now all use
`safeStoreText`; no raw application scalar write remains.

The fresh pass repeated all 24 rows and three constraints. It found the
symmetric removal discrepancy: `safeRemoveStored` contained reset/clear
failure but only logged it, so the user was not warned that deleted settings
could return after restart. Removal now uses the same throttled durability
toast as writes. Failure-injection tests confirm both helpers return false,
never throw into their callers, and schedule honest feedback. The second pass
found no further material offline TV robustness gap.

## Verification

- `node --check js/app.js` passed.
- Dedicated scalar write/removal failure-injection contracts and focused
  connectivity/library/queue/track/storage regressions passed.
- The complete fail-fast offline `webUnitTest/*.test.js` suite passed 29/29.
- A final quiet syntax and full-suite pass also passed.
- No TV, phone, LAN, USB, deployment target or external service was contacted.

This worker completes Cycle 4 / Loop 2 only. The primary orchestrator retains
ownership of later cycle/loop dispatch and reconciliation.
