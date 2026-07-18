# Cycle 5 / Loop 3 — TV intended/professional/current discrepancy audit

Date: 2026-07-15  
Scope: latest `<tv-project>` tree, offline TV app only  
Method: each intended feature was compared with the relevant professional TV
media pattern and exact current implementation. The simplified player and
focus-preserving seek paths were re-audited explicitly. Security-only findings
and claims requiring hardware, services or deployment are excluded.

| ID | Intended behavior | Professional-grade pattern | Exact current result, severity/impact/root cause/evidence |
|---|---|---|---|
| C5D-01 | Home surfaces current and recent media without damaging history. | Independent, clearable rails with stable identity, progress and availability. | Aligned. Cutoff-based rail clearing is non-destructive; local/remote cards retain resume and availability (home-rail and remote-recent tests). |
| C5D-02 | Internal and USB media appear without freezing or corrupting the prior library. | Incremental generation-owned indexing with cancel/resume, limits and retained good state. | Aligned (`reconcileLibrary`, incremental scan/storage tests). |
| C5D-03 | Library search/filter/sort/facets/paging remain durable and navigable. | Normalized guarded view state, stable ordering and focus restoration. | Aligned (library grouping/speed and persistence contracts). |
| C5D-04 | Details and file management expose safe resume/favorite/watched/rename/delete actions. | Stable media identity, busy ownership, confirmation and route-safe terminal feedback. | Aligned (details/product/storage contracts). |
| C5D-05 | Sources browse computer/phone folders and recover from unavailable routes. | Bounded requests, stale-result authority, cached/error/empty states and explicit retry. | Aligned after Cycle 5 Loop 2; roster/catalog/probe/hash requests are bounded and generation checked. |
| C5D-06 | Prepare unsupported media from either computer catalogs or reachable phone URLs. | Validated source-aware request construction, durable jobs, bounded start/poll/cancel and idempotent retry. | Aligned. Phone URL and desktop source/path bodies are validated by `preparation-request.js`; preparation lifecycle remains bounded and recoverable. |
| C5D-07 | Up Next supports continuous play, reorder/remove, previous and history replay. | Normalized immutable queue transitions with availability gating and stable focus after every mutation. | **P2 fixed.** Reorder preserved the same action, but removing an upcoming/history/current row rerendered the page and called `focusFirst`, losing the user's place. Root: removal had no pre-mutation neighbor identity. `queueRemovalFocus` now derives the next visible or previous surviving row in page display order; current removal focuses the promoted current title, and empty removal alone uses page fallback (`js/app.js:203-211`; Cycle 5 Loop 3 behavioral contract). |
| C5D-08 | Queue management remains usable over playback. | Context-preserving menu with honest disabled bounds and stable queue IDs. | Aligned in the authoritative tree. Entry chooses the first useful action; reorder preserves action/ID, removal chooses a surviving neighbor, clear/empty chooses Close, and Back returns to Up Next (`showPlayerQueueMenu`; queue/Cycle 6 tests). |
| C5D-09 | Playback prioritizes video, exposes essential controls and never resets the current selection while seeking or using transport keys. | Compact auto-hiding transport row, advanced More menu, global hardware transport, focus identity across D-pad/media/button actions and one declarative hierarchy. | **P2 fixed.** Earlier Loop 3 work removed the contradictory legacy renderer, leaving one eight-control `playerMarkup`. The formal latest-tree audit found a separate discrepancy: when any player menu was open, its early key branch handled Rewind/Fast-forward but swallowed Stop, Play, Pause and Play/Pause. Impact: dedicated remote transport appeared broken exactly while choosing tracks/settings/queue options. Root: menu dispatch returned before the global transport branch. Menu dispatch now handles 413/415/19/10252 before navigation and uses the systemic focus-preserving reveal, so non-terminal transport retains the exact menu option (`js/app.js:531-537,578,620`; playback/Cycle 5 Loop 3 tests). |
| C5D-10 | Audio/subtitle selection, language, sync and cache behavior remain discoverable. | Current-value More entries, inert unavailable options, isolated track failure, stable submenu action and bounded cache management. | **P2 fixed.** Subtitle −0.5s/Reset/+0.5s rebuilt the track menu and always focused the selected subtitle row. Root: reconstruction carried no initiating sync key. `openTrackMenu(type, preferred)` and `focusTrackMenu` restore the exact enabled sync action, while initial entry still selects the active track. Parser/mapping/cache failure-isolation tests remain passing (`js/app.js:610-613`; playback focus test). |
| C5D-11 | Media information is useful without misleading placeholders. | Named modal, known telemetry, honest Unknown values and one-layer Back. | Aligned in the authoritative tree. Media Info is named and returns to its exact Playback Options parent instead of collapsing both layers (`showPlayerInfoMenu`, `returnFromPlayerMenu`). |
| C5D-12 | Resume/completion/Back restore the expected title and screen. | Guarded checkpoints, completion clearing and exact return context. | Aligned (player lifecycle and queue tests). |
| C5D-13 | Playback failures retain user intent and expose useful recovery. | Attempt-scoped watchdogs with classified Retry/Back/Prepare/Network actions. | Aligned (watchdog and recovery contracts). |
| C5D-14 | Saved transfers reject files that do not fit and remain recoverable. | Preflight reservation, immutable destination, verification, FIFO ownership and terminal settlement. | Aligned (transfer admission/parity tests). |
| C5D-15 | Direct transfers resume accurately after interruption. | Fingerprinted checkpoints, exact offsets, integrity, delete exclusion and bounded retention. | Aligned (direct-resume tests). |
| C5D-16 | Transfers show active/queued/partial/history state and action progress. | Rate/ETA, retry metadata, canonical terminals and bounded history. | Aligned (transfer UI/professional contracts). |
| C5D-17 | Storage shows capacity/destination and permits safe cleanup. | Serialized inventory, per-root reservations, disconnected gating and managed transient cache. | Aligned (storage and subtitle-cache suites). |
| C5D-18 | Bulk delete/move/copy is safe and explainable. | Snapshot selection, collision/capacity checks, owned progress and partial-failure detail. | Aligned (storage operation contracts). |
| C5D-19 | Devices shows current connected names/presence truthfully. | Loading/error/cached/live states, bounded refresh and stale-request rejection. | Aligned (device registry and timeout contracts). |
| C5D-20 | Settings safely controls playback, endpoint, diagnostics, network and cache. | Validated guarded changes with reconnect, reset and explicit status. | Aligned (connectivity/cache contracts). |
| C5D-21 | Network testing explains local playback/transfer headroom. | One-shot bounded RTT/throughput result with busy/error/retry. | Aligned (`runNetworkDiagnostic`). |
| C5D-22 | Logs allow failures to be root-caused quickly. | Bounded structured queue, cause/context/correlation viewer, upload timeout and retry health. | Aligned (diagnostic viewer and timeout tests). |
| C5D-23 | Every TV interaction is D-pad accessible and selection stable. | Named dialogs, honest disabled states, semantic feedback, global hardware transport and deterministic focus ownership across rerender. | Aligned after C5D-07/09/10. Systemic `showPlayerControls` fallback preserves a connected action/timeline/menu option, page and in-player queue mutations retain a logical row, subtitle sync retains its exact action, nested Back unwinds once, and all hardware transport keys operate inside player menus. |
| C5D-24 | Back/background/exit checkpoint state and release owned resources. | Layer-first Back behavior, generation invalidation and explicit player/socket shutdown. | Aligned (lifecycle contracts). |
| C5D-C1 | Chapters and accurate seek-frame previews. | Native chapter/frame extraction or supplied server metadata. | Excluded platform constraint: AVPlay exposes neither chapter inventory nor frame-at-time extraction. |
| C5D-C2 | TV acts as an always-on conventional server. | Background host service independent of foreground app lifecycle. | Excluded platform constraint for a packaged Tizen web app. |
| C5D-C3 | Every codec/HDR/removable device always works. | Hardware/firmware/content capability negotiation and physical acceptance. | Excluded platform/content variability; probing/preparation and device tests remain necessary. |

## Explicit player/focus re-audit

The updated single-source player was checked against every requested trigger:

- D-pad Left/Right (37/39) on the timeline calls `previewSeek`, preserves the
  timeline element through repeated preview, and `commitSeek` performs no
  focus mutation.
- Media Rewind/Fast-forward (412/417) calls relative `seekBy`; a visible action
  or exact More/track option remains selected.
- Clicking −10s/+10s retains the clicked button and no redundant generic
  `activatePlayerControl` focus runs afterward.
- With hidden controls there is no selected control to preserve; Left/Right
  establishes timeline focus, while media keys use the directional seek button
  as an honest visible fallback.
- The More menu is named, lists current Audio/Subtitles/Repeat/Speed/Aspect
  values, disables unavailable choices, accepts media seek without losing its
  option, and Back/Close returns focus to More.
- Stop, Play, Pause, Play/Pause, Rewind and Fast-forward remain global while
  More, Audio, Subtitles, Info or Up Next is open. Non-terminal commands retain
  the highlighted menu option; Stop intentionally closes playback.
- Menu reconstruction is focus-keyed rather than position-based. Queue rows
  restore by stable ID/action or surviving neighbor, and subtitle sync restores
  the exact −0.5s/Reset/+0.5s action.
- The base row contains only Previous, −10s, Play/Pause, +10s, Next, Up Next,
  More and Close; Play/Pause has primary emphasis, advanced controls have one
  discoverable menu, and chrome still auto-hides after playback resumes.

## Mandatory post-fix re-audit

The formal pass first reconciled the stale Cycle 5 ledger against the latest
shared tree. It preserved the later single renderer, systemic
`showPlayerControls` focus fallback, parent-aware nested menus, in-player queue
focus and attempt-scoped seek callbacks. Advanced `data-player="audio"`,
`subtitles`, `repeat`, `speed`, `display` and `info` controls remain absent from
`playerMarkup` and present only as `data-player-setting` choices.

The global transport fix was re-audited through both dispatcher branches. With
no menu, the existing Stop/Play/Pause/Play-Pause/Rewind/Fast-forward behavior is
unchanged. With a menu, those keys now execute before menu navigation returns;
Up/Down/Select/Back retain their existing semantics. The systemic reveal rule
means Play/Pause commands do not replace a connected menu selection. Stop is a
terminal transition and correctly tears down the player.

The adjacent focus pass found page-level queue removal still used `focusFirst`
even though reorder and the in-player queue were identity-aware. The fix derives
a neighbor before mutation using the same visible order as the page, including
the reverse bounded history list. It then rechecked first/middle/last/single
removal, current promotion, disabled boundaries and unusual stable IDs. Subtitle
sync reconstruction was also verified to reject a disabled preferred target and
fall back to the selected track. The second complete 24-feature comparison found
no further material offline discrepancy.

## Verification

- `for f in js/*.js; do node --check "$f"; done` passes 6/6 files on
  both post-fix gates.
- Focused behavioral player tests verify selection identity, D-pad preview and
  commit, all six hardware transport keys inside a menu, More-menu seeking,
  hidden fallback and the essential control hierarchy.
- Queue behavior tests verify page and in-player reorder/removal focus,
  current-title promotion, reverse-history neighbor selection and empty fallback.
- Track-menu tests verify exact subtitle-sync focus after reconstruction and
  selected-track fallback when no preferred action is supplied.
- Focused helper-order, watchdog, queue, track/subtitle, preparation, timeout,
  diagnostics and storage regressions pass.
- `for f in webUnitTest/*.test.js; do node "$f"; done` passes 42/42 in
  the complete fail-fast post-fix gate.
- The identical all-JS syntax and 42-test commands pass a second time after
  documentation reconciliation.
- No TV, phone, LAN, USB, deployment target or external service was contacted.

This worker completes Cycle 5 / Loop 3 only. The primary orchestrator retains
ownership of later orchestration and deployment decisions.
