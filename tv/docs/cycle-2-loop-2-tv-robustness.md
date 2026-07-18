# Cycle 2 / Loop 2 — TV per-feature robustness audit

Date: 2026-07-15  
Scope: `<tv-project>`, offline TV application only  
Method: every feature was checked for normal/empty/loading/error/disabled
states, D-pad/focus/accessibility, asynchronous ordering, lifecycle/restart,
source/storage disappearance, pause/resume/cancel/retry, corrupt persistence,
capacity, recovery, and honest feedback.

Security-only findings and documented Tizen/AVPlay impossibilities are excluded.
No device, LAN, USB, deployment target, or external network was contacted.

| ID | Feature robustness checklist | Current behavior and root cause | Severity / impact | Resolution | Exact references / verification |
|---|---|---|---|---|---|
| C2R-01 | Startup and persisted-state corruption | Valid-but-wrong-type arrays/objects, incomplete diagnostics, invalid enums, and oversized queue history are normalized and bounded before consumers run. Critical JSON writes/removals are guarded; quota failure is logged and honestly surfaced without crashing the active session. | Resolved P1 — malformed/quota-damaged state no longer prevents startup or synchronously crashes mutations | Resolved | `js/app.js:17-61`; malformed-state and persistence contracts in `webUnitTest/transfer-admission.test.js` and `webUnitTest/cycle-2-loop-2-tv-robustness.test.js` |
| C2R-02 | Home loading/empty/offline/artwork states | Local/remote cards have empty, availability, progress, and broken-art fallback. Corrupt recents are normalized/bounded. | Aligned | None | Home/product parity tests |
| C2R-03 | Library scan/restart/cancel/failure | Incremental checkpoint traversal yields, persists, resumes, cancels, and retains entries it cannot disprove. Malformed checkpoint fails the version/shape gate. | Aligned after C2R-01 library normalization | C2R-01 | incremental scan tests |
| C2R-04 | Library browse/facets/focus | Empty/search/filter/facet/page states are explicit; direct facet dialog is named, scrollable, and restores focus. Invalid persisted filter/sort/facet enum handling is part of C2R-01. | Aligned after C2R-01 | C2R-01 | Cycle 2 Loop 1 contracts |
| C2R-05 | Details rename/delete async failure and storage disappearance | Mutations occur only in native success callbacks; errors remain actionable; unavailable storage blocks play/queue and reconciliation retains uncertain entries. | Aligned | None | rename/delete helpers and availability tests |
| C2R-06 | Source list/path races and disappearance | Request generations reject stale list/browse responses; offline advertisements invalidate the active path; loading/error/retry/All Sources states are explicit. | Aligned | None | `sourceRequestId`, source/device handlers |
| C2R-07 | Source probe/preparation cancellation and restart | Probe callbacks use a choice generation. Preparation persists, polls with bounded failure, recovers by ID, and `mergePreparationResult` automatically follows a pre-accept `cancelRequested` once the ID arrives. | Aligned | None | preparation helpers/contracts |
| C2R-08 | Source Save-to-TV integrity lookup | Hash lookup captures the choice generation and requires the original, connected Save button to remain active before either success or fallback can mutate UI/admit a transfer. Closing or replacing the dialog abandons the callback and logs why. | Resolved P1 — Cancel/Back cannot cause an unexpected transfer or erase later UI | Resolved | `js/app.js:231`; source-generation contract in `webUnitTest/cycle-2-loop-2-tv-robustness.test.js` |
| C2R-09 | Playback open/prepare/buffer races | Attempt IDs and watchdog cleanup reject stale callbacks; prepare/buffer are bounded; errors preserve context and recovery. | Aligned | None | playback watchdog tests |
| C2R-10 | Playback controls/seek/track failure | D-pad and hardware keys are state-aware; failed seek restores prior play state; track/subtitle failures leave playback intact and report status. | Aligned | None | player/track contracts |
| C2R-11 | Resume/completion/queue lifecycle | Timer checkpoints, background checkpoint/pause, natural completion, countdown generation, unavailable retry/skip/remove, and restart queue recovery are implemented. | Aligned | None | queue state/contracts |
| C2R-12 | System transfer admission/control/restart | Admission slot, root reserve, queue destination lock, stale callback guards, pause/resume/cancel/retry, Download API recovery, and exact verification are covered. | Aligned after C2R-01 transfer-queue normalization | C2R-01 | transfer admission/destination tests |
| C2R-13 | Direct transfer interruption/resume/cancel | v2 flush/checkpoint, identity validation, bounded partial cleanup, cancel removal, digest verification, and terminal logs/history are implemented; v1 limitations are honest. | Aligned after C2R-01 state normalization | C2R-01 | direct resume/dynamic transfer tests |
| C2R-14 | Transfer UI/persistence capacity | Active/queued/history/partial states are explicit and bounded. Critical queue/history wrong-type persistence is not normalized before rendering. | P1 via C2R-01 | C2R-01 | transfers view/startup |
| C2R-15 | Storage inventory overlap and disappearance | Inventory reads serialize/coalesce. Intermediate superseded results do not render, invoke waiters, or admit queued transfers; all waiters complete only after the newest inventory is authoritative. | Resolved P1 — a stale mount/capacity result cannot admit work or overwrite the latest storage state | Resolved | `js/app.js:12,271`; overlapping-read dynamic coverage in `webUnitTest/transfer-admission.test.js` |
| C2R-16 | Bulk storage operation lifecycle | Completion captures route ownership. It updates/focuses Storage and owns its modal only while Storage remains visible; navigation or a newer dialog is preserved and completion is reported by toast instead. | Resolved P1 — asynchronous completion cannot hijack navigation or erase newer UI | Resolved | `js/app.js:261`; route/modal ownership contract in `webUnitTest/cycle-2-loop-2-tv-robustness.test.js` |
| C2R-17 | Devices stale/duplicate/disconnect state | Stable IDs merge updates; socket ownership/server behavior prevents duplicate stale rows; disconnect marks cached devices offline; Browse is disabled without a share. | Aligned | None | multi-sender/device contracts |
| C2R-18 | Settings/route persistence | Desktop route is validated and resets related connections/diagnostic context; toggles and destination are explicit. Invalid enum/type normalization belongs to C2R-01. | Aligned after C2R-01 | C2R-01 | connectivity tests |
| C2R-19 | Network diagnostic restart/race | Live requests supersede old routes and time out. A persisted `running` state is converted at startup into an explicit interrupted error and the repair is persisted, so no nonexistent request can hold the UI disabled. | Resolved P2 — restart recovery is actionable and honest | Resolved | `js/app.js:12,34-36,272`; interrupted-diagnostic startup coverage in `webUnitTest/cycle-2-loop-2-tv-robustness.test.js` |
| C2R-20 | Diagnostic queue/collector failures | Queue is bounded, collector retry backs off, failures retain events, manual flush/view/clear exist. Wrong-type `logQueue`/health persistence can crash before this machinery runs. | P1 via C2R-01 | C2R-01 | logging helpers |
| C2R-21 | Modal/focus/accessibility | Dialogs receive names, focus is restored/falls back, disabled controls are skipped, semantic progress and reduced motion exist. Async modal ownership issue is C2R-08/C2R-16. | Aligned after those fixes | C2R-08, C2R-16 | professional/Cycle 2 contracts |
| C2R-22 | Background/pagehide/exit | Playback checkpoints/pauses, queue countdown cancels, resumable direct work checkpoints, orderly exit closes AVPlay/peer/socket, system download survives. | Aligned | None | lifecycle contract |
| C2R-C1 | Chapters/seek-frame previews | Platform API absent | Excluded platform constraint | None | AVPlay capability doc |
| C2R-C2 | Always-on TV server/background direct receiver | Unsupported TV web-service model | Excluded platform constraint | None | durable development reference |
| C2R-C3 | Universal codec/HDR/storage hardware guarantee | Content/firmware/hardware variability requires probe/fallback/physical acceptance | Excluded variability | None | compatibility and storage docs |

## Material implementation result

C2R-01, C2R-08, C2R-15, C2R-16, and C2R-19 were implemented and resolved.
The changes cover startup/persistence resilience, asynchronous modal ownership,
serialized storage authority, route-safe bulk completion, and interrupted
network-test recovery.

## Mandatory post-fix re-audit

The same 22-feature checklist was repeated after implementation. That pass
found and corrected five integration details before closure:

- the startup source-device repair write now uses guarded persistence;
- partially shaped diagnostic-health records receive every required default;
- playback queue items/history are bounded during normalization;
- superseded storage inventory results remain non-rendering until the newest
  serialized read completes; and
- isolated scan/device/track test harnesses model guarded persistence, while
  stale source assertions now require it.

After those corrections, no material offline TV robustness discrepancy remains.
Security-only concerns and the three documented platform/hardware constraints
remain intentionally excluded.

## Verification

- `node --check js/app.js` — passed.
- Focused Cycle 2 Loop 2, transfer-admission, preparation, parity, track,
  incremental-scan, device-registry, and playback-queue tests — passed.
- Full offline TV regression: all 23 `webUnitTest/*.test.js` files passed in one
  fail-fast run after the post-fix re-audit.
- No TV, phone, LAN, USB, deployment target, or external network was contacted.
