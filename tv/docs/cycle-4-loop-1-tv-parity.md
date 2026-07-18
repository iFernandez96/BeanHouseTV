# Cycle 4 / Loop 1 — TV professional parity audit

Date: 2026-07-15  
Scope: latest `<tv-project>` tree, offline TV app only  
Authority: original requirements in `<private-development-notes>`,
prior completed matrices, current implementation/tests, and the development
watchdog

The matrix compares every intended television feature with mature local-media
TV application behavior. Security-only work, platform-impossible behavior and
claims requiring physical hardware or a service are excluded.

| ID | Feature / professional pattern | Latest implementation comparison | Severity, impact, root cause | Resolution / exact evidence |
|---|---|---|---|---|
| C4TV-01 | Home discovery/resume | Local and remote Continue Watching plus recent cards preserve identity, current phone routes, progress, availability and fallback artwork. | Aligned. | Home/product parity and C3/L3 route contracts. |
| C4TV-02 | Incremental internal/USB discovery | Bounded checkpointed traversal, cancel/resume, generation authority, failure retention and responsive rendering match mature indexing. | Aligned; hardware acceptance excluded. | Scan/storage suites. |
| C4TV-03 | Professional Library | Persistent search, direct filter/sort/facets, paging, stable ordering, grouping, bulk play and explicit empty states are present. | Aligned. | Library/professional contracts. |
| C4TV-04 | Details/file management | Resume/restart, favorite/watched, queue actions, preview retry, identity-safe rename/delete and unavailable-drive gating are complete. | Aligned. | Details/storage/queue coverage. |
| C4TV-05 | Connected source discovery | Loading/error/retry, active-route refresh, nested browse, recursive search, paging, thumbnails and offline states are explicit. | Aligned. | Source and C3/L3 contracts. |
| C4TV-06 | Compatibility/preparation | Five compatibility outcomes, original fallback, durable job progress, retry/cancel and play/save handoff match mature preparation flows. | Aligned. | Compatibility/preparation suites. |
| C4TV-07 | Durable Up Next screen | Queue state durably stored current/upcoming/history, but the screen exposed only current/upcoming. Removing an idle current also left upcoming titles stranded behind an empty Current panel. | **P1** — previously watched titles could not be replayed/removed from the advertised queue history, and a normal removal produced a misleading non-playable head state. Root: history was treated only as an internal Previous stack and current removal reused generic deletion. | Fixed with immutable `queueReplayHistory`/`queueClearHistory`, a D-pad Recently Played panel with Play again/Remove/Clear history, and next-title promotion when idle current is removed (`js/app.js:72,81,201-204`). |
| C4TV-08 | In-player queue | Play-now, reorder/remove/clear stay available during playback without losing queue identity/context; Previous uses the same durable history. | Aligned after C4TV-07 exposes history outside playback. | Player queue contracts. |
| C4TV-09 | Core player controls | Bounded prepare/buffer, timeline seeking, acceleration, play/pause, speed, aspect, media keys and honest disabled track controls match mature TV interaction. | Aligned within AVPlay. | Player/watchdog coverage. |
| C4TV-10 | Audio/subtitles | Per-title and language choices, Off, external cache, route rebinding, selected labels and sync controls are complete. | Aligned; physical format acceptance excluded. | Track/subtitle suites. |
| C4TV-11 | Player information | Known video/audio telemetry and honest Unknown values provide useful media diagnostics. | Aligned. | Player-info contract. |
| C4TV-12 | Resume/completion/return | Timed/background checkpoints, completion thresholds, replay, exact return context and cancelable countdown are implemented. | Aligned. | Lifecycle/queue coverage. |
| C4TV-13 | Playback recovery | Attempt-scoped watchdogs, classified Retry/Back, preparation and network-health actions preserve context. | Aligned. | Watchdog/preparation tests. |
| C4TV-14 | System download transfers | Capacity reservation, immutable destination, FIFO controls, restart recovery, verification and terminal metadata match mature downloads. | Aligned. | Transfer admission/parity suites. |
| C4TV-15 | Direct resumable transfers | Capacity, progress, pause/checkpoint, integrity, truthful cleanup and terminal queue release are complete. | Aligned after C3/L3. | Direct-resume/transfer contracts. |
| C4TV-16 | Transfers/history | Active progress/rate/ETA, queued order, partial inventory, retry and canonical bounded history are explicit. | Aligned. | Transfer/professional coverage. |
| C4TV-17 | Storage inventory/destination | Serialized authoritative reads, per-root capacity, persistent destination and disconnected warnings match professional behavior. | Aligned; USB acceptance excluded. | Storage suites. |
| C4TV-18 | Bulk storage management | Selection, projected reclaim, capacity/collision checks, progress, partial-failure detail and route-safe feedback are present. | Aligned. | Storage robustness/parity tests. |
| C4TV-19 | Devices | Loading/error/empty/cached states, live stable identity, truthful presence and Browse are implemented. | Aligned. | Device registry/C3 contracts. |
| C4TV-20 | Settings/connectivity | Playback toggles and validated editable/reset route reconnect dependent services and invalidate stale requests. | Aligned. | Connectivity tests. |
| C4TV-21 | Network Health | Persisted route-aware one-shot RTT, throughput and title-headroom results provide actionable feedback. | Aligned. | Product parity/C3 robustness. |
| C4TV-22 | Diagnostics/triage | Durable bounded structured logs, retry health and visible manual send state make errors traceable. | Aligned. | Diagnostics contracts. |
| C4TV-23 | D-pad/accessibility/feedback | Spatial focus, restoration, named dialogs, semantic progress, live results and inert busy controls cover the new history actions. | Aligned after C4TV-07. | Professional and Cycle 4 contracts. |
| C4TV-24 | Back/background/exit | Back unwinds modal/detail/source/route; lifecycle checkpoints and resource shutdown preserve durable state. | Aligned. | Lifecycle contract. |
| C4TV-C1 | Chapters/frame seek previews | AVPlay lacks chapter inventory and frame-at-time extraction. | Excluded platform constraint. | `docs/avplay-capabilities.md`. |
| C4TV-C2 | Always-on TV server/background receiver | A Tizen web app cannot host the requested conventional always-on service. | Excluded platform constraint. | Durable development reference. |
| C4TV-C3 | Universal codec/HDR/storage guarantee | Firmware, content and removable hardware vary; probing/preparation and physical acceptance are required. | Excluded platform/content variability. | Compatibility/storage documentation. |

## Implementation result and mandatory post-fix re-audit

C4TV-07 was the material actionable discrepancy. The implementation now makes
the already-durable history a first-class queue surface without changing its
Previous/repeat semantics. Replay removes the selected entry from history,
moves the old current into history, preserves upcoming order and starts the
selected title. Current removal promotes the first upcoming title.

The mandatory fresh pass repeated all 24 comparisons and three constraints.
It found two adjacent presentation issues: only the ten newest history rows are
rendered, which would leave older bounded entries without a removal path, and a
history replay for disconnected local storage initially remained enabled.
`Clear history` now clears the complete durable history while preserving
current/upcoming state, while replay uses the same availability label and inert
state as current/upcoming items. The second pass found no further material
offline TV parity discrepancy.

## Verification

- `node --check js/app.js` passed.
- Dedicated Cycle 4 queue-history/current-removal contracts and pure state
  tests passed with prior queue/player/professional regressions.
- The complete fail-fast offline `webUnitTest/*.test.js` suite passed 28/28.
- A final quiet syntax and full-suite pass also passed.
- No TV, phone, LAN, USB, deployment target or external service was contacted.

This worker completes Cycle 4 / Loop 1 only. The primary orchestrator retains
ownership of later cycle/loop dispatch and reconciliation.
