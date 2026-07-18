# Cycle 2 / Loop 1 — TV professional parity audit

Date: 2026-07-15  
Scope: `<tv-project>`, offline television application only  
Requirements: `<private-development-notes>`, prior durable audit,
current source/tests, and `<private-development-notes>`

This matrix re-inventories every television feature after the initial audit
cycles. “Professional pattern” means behavior expected from a mature local-media
television app operated primarily with a D-pad. Security-only work and the
documented Tizen/AVPlay impossibilities are excluded. No physical acceptance is
claimed.

| ID | Feature / intended behavior | Professional comparison | Current implementation / exact root cause | Severity and user impact | Resolution | Exact evidence / verification |
|---|---|---|---|---|---|---|
| C2TV-01 | Home dashboard, Continue Watching, recents, active work | Durable local/remote resume cards with artwork, availability, progress, and useful empty states | Aligned. Local and remote state is merged, bounded, artwork-aware, and availability-aware; active transfer has a shortcut. | Aligned | None | `views.home`, `remoteRecentAvailability`, product parity tests |
| C2TV-02 | Recursive internal/USB discovery | Incremental, restart-safe, non-destructive scan with progress and cancel | Aligned. Durable checkpoints, UI yields, failure retention, cancel, supported container set, and storage-change refresh exist. | Aligned; hardware acceptance only | None | `reconcileLibrary`, `runIncrementalScan`; incremental/storage tests |
| C2TV-03 | Library browse and discovery | Search, stable sort, direct filters/facets, pagination, artwork, resume/watched/favorite badges | Resolved. Storage/folder controls now open a named, scrollable D-pad choice dialog with direct All selection, selected state, and full folder paths. | P2 resolved — arbitrary facets no longer require repeated cycling and duplicate leaves are distinguishable | Added `showLibraryFacetMenu`; facet controls now open it and show the full active path | `showLibraryFacetMenu`, `enhanceLibraryGrouping`, `.facet-options`; Cycle 2 contract and full suite pass |
| C2TV-04 | Details and single-item management | Play/resume/restart, queue, favorite/watched, safe rename/delete, correct durable identity | Aligned after queue/archive mutation fixes and same-folder collision validation. | Aligned | None | `views.details`, `showRename`, `confirmDelete`; professional parity contract |
| C2TV-05 | Connected source discovery and refresh | Loading/offline/error/retry states, always-reachable refresh, stable nested navigation | Aligned. Root refresh, nested browse/back/search/paging, explicit errors, and source availability are present. | Aligned | None | `views.sources`, `enhanceSourceRefresh`, `loadSources`, `loadSourcePath` |
| C2TV-06 | Source search and folder play | Recursive title search, paging safety, complete-folder play/shuffle only | Aligned. Search state and empty messaging are explicit; bulk play is disabled for incomplete/paged results. | Aligned | None | `enhanceSourceSearch`, `queueSourceMedia`; source-search/queue contracts |
| C2TV-07 | Source play/save compatibility | Probe-aware direct/remux/transcode outcome, explicit fallback, background preparation | Aligned. Direct Play is the only positive claim; incompatible/unknown media offers Try original or prepare play/save with persisted progress/recovery. | Aligned | None | `showSourceActions`, preparation helpers; compatibility/preparation tests |
| C2TV-08 | Durable Up Next | Current/upcoming/history, promotion, reorder/remove/clear, previous/next/repeat, unavailable recovery | Aligned on queue screen and player menu, including in-player Play now. | Aligned | None | queue helpers, `showPlayerQueueMenu`; queue state/contracts |
| C2TV-09 | Core playback controls | D-pad timeline, play/pause, accelerated seek, aspect, speed, media keys, auto-hide | Aligned within AVPlay capabilities. | Aligned | None | player controls/key handling; watchdog/track contracts |
| C2TV-10 | Audio/subtitles and per-title preferences | Selected track, explicit Off, language preference, sidecar cache, sync, isolated failure | Aligned. Local/remote sidecars, bounded local cache, selection restore, and ±0.5 s sync exist. | Aligned; physical format acceptance only | None | track helpers, `subtitle-cache.js`; subtitle/track tests |
| C2TV-11 | In-player media information | Describe the track actually being heard and use known telemetry when firmware omits current fields | Resolved. Info uses the selected audio position, shows its language, and falls back to captured width/height/codec telemetry when the current track envelope is sparse. | P2 resolved — diagnostics now describe the heard stream and retain known dimensions | Updated `showPlayerInfoMenu` selected-track and telemetry fallback logic | Cycle 2 player contract, syntax, and full suite pass |
| C2TV-12 | Resume, watched, completion, and return context | Periodic checkpoint, background checkpoint, natural completion, exact origin restoration | Aligned for local and remote media with five-second checkpoints and queue countdown controls. | Aligned | None | `savePlayerPosition`, `completePlayback`, lifecycle handlers |
| C2TV-13 | Playback fault recovery | Bounded prepare/buffer watchdogs, Retry/Back, network health, compatible-copy fallback | Aligned. Attempt-scoped cleanup and queue-aware recovery exist. | Aligned | None | watchdog/recovery functions and tests |
| C2TV-14 | Tizen system-download transfers | Atomic capacity admission, reserve, queue, destination lock, progress/control, recovery, integrity | Aligned. Per-root 64 MiB reserve, durable queue/state, pause/resume/cancel, recovery, size/SHA verification, retry history. | Aligned; physical acceptance only | None | transfer admission/destination tests |
| C2TV-15 | Direct WebRTC fallback | Receiver cancel, progress/rate/ETA, checkpoint resume, integrity, terminal history/logging | Resolved. Legacy completion normalizes the saved in-memory/durable source from its actual path/root and includes destination/path in the `stored` envelope; v2 behavior is unchanged. | P1 resolved — legacy USB media and sender status retain the correct destination identity | Centralized legacy terminal normalization in `sendChannel` while the exact incoming context is still available | Dynamic internal/USB legacy and v2 tests in `transfer-admission.test.js`; full suite passes |
| C2TV-16 | Transfers screen/history | Active phase/bytes/rate/ETA, controls, queue, partial inventory, scrollable bounded terminal history | Resolved. History renders both terminal explanation and normalized destination. Completed rows say Saved to; failed/canceled rows correctly say Destination. | P3 resolved — history explains the outcome and where it targeted/landed | Enhanced history detail composition without changing persistence schema | `enhanceTransferHistory`; Cycle 2 contract and full suite pass |
| C2TV-17 | Storage inventory and destination | Per-root capacity, writable destination selection, refresh, unavailable-state clarity | Aligned; selected destination is reflected across Storage and Devices. | Aligned; USB hardware acceptance only | None | `readStorage`, storage view; destination tests |
| C2TV-18 | Bulk storage cleanup/copy/move | Largest-first selection, projected bytes, reserve, collision safety, explicit progress and terminal summary | Resolved. Active batches expose operation label, current item, completed/total count, and semantic percent. Selection/destination controls are truly disabled while their handlers are intentionally inert; terminal state clears before summary/toast. | P1 resolved — slow storage work has unmistakable, non-misleading feedback | Added `storageOperationProgress`, render enhancement, semantic progress markup/CSS, and busy-control disabling | Cycle 2 storage contracts, syntax, and full suite pass |
| C2TV-19 | Devices | Live computer/phone identity, online/configured status, Browse, refresh | Aligned, including selected saved destination wording. | Aligned | None | `views.devices`, registry handlers; multi-sender contract |
| C2TV-20 | Settings and connection recovery | Persisted behavior toggles, editable route, reconnect/reset, storage destination | Aligned. | Aligned | None | settings view/editor/connectivity tests |
| C2TV-21 | Network health and diagnostics | Persisted route-aware speed test, RTT/throughput/title bitrate assessment, actionable recovery | Aligned. Old-route results are superseded and title bitrate context is shown. | Aligned | None | network diagnostic helpers/product parity tests |
| C2TV-22 | Structured logging and triage | Bounded durable logs, structured terminal causes, flush/view/clear, collector health | Aligned for in-scope TV paths, including direct/system transfer and player failure events. | Aligned | None | logging helpers/settings; professional contracts |
| C2TV-23 | D-pad/accessibility/visual feedback | Visible focus, scroll into view, named dialogs, semantic progress, reduced motion, disabled inert work | Aligned except storage batch feedback tracked as C2TV-18. Dialog names are normalized without changing restoration. | Aligned after C2TV-18 | C2TV-18 | `focusMove`, `ensureDialogLabels`, CSS reduced-motion/progress rules |
| C2TV-24 | Back, background, and exit | Modal/detail/source unwind, explicit exit confirmation, orderly checkpoints/cleanup | Aligned. System downloads remain delegated to Tizen; direct work checkpoints where supported. | Aligned | None | lifecycle/exit handlers and professional parity contract |
| C2TV-C1 | Chapters and seek-frame previews | Use only when platform or source protocol supplies metadata/storyboards | AVPlay SDK exposes neither chapter inventory nor thumbnail-at-time. | Excluded platform constraint | None | `docs/avplay-capabilities.md` |
| C2TV-C2 | Always-on TV-hosted server/background receiver | Only promise supported background services | Tizen web app cannot host a conventional listening service; system download is the durable background path. | Excluded platform constraint | None | durable development reference |
| C2TV-C3 | Universal codec/HDR guarantee | Probe content and offer compatible copy | Firmware/content variability remains; probe/preparation is the professional fallback. | Excluded platform/content variability | None | compatibility envelope/tests |

## Material implementation set and post-fix re-audit

The implementation set was C2TV-03, C2TV-11, C2TV-15, C2TV-16, and C2TV-18;
all are resolved above. The mandatory re-audit repeated the intended/current/
professional comparison for every inventory row and found two adjacent polish
issues introduced or exposed by the batch:

1. Storage selection and destination buttons remained focusable while the busy
   event guard intentionally ignored them. They are now actually disabled and
   carry `aria-disabled=true` for the whole asynchronous operation.
2. The first history-detail implementation labeled every destination “Saved
   to,” which was false for failed/canceled attempts. Completed rows use “Saved
   to”; other terminal states use “Destination.”

Both were fixed before the final full regression. No additional material
functional or polish discrepancy remained. Security-only items and C2TV-C1 to
C2TV-C3 remain excluded by scope/platform reality.

## Verification record

- `node --check js/app.js` passed.
- New focused contract coverage passes in
  `webUnitTest/cycle-2-loop-1-tv-parity.test.js`.
- Dynamic legacy direct tests cover internal and selected USB completion,
  library source identity, and destination/path terminal envelopes.
- Every `webUnitTest/*.test.js` file passes after the re-audit corrections:
  22/22 files.
- No TV, phone, LAN service, USB drive, deployment target, or external network
  was contacted. Hardware acceptance debt is unchanged.

Worker completion is not overall program completion. Remaining audit cycles
stay owned by the primary orchestrator and must be dispatched independently.
