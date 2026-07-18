# Cycle 6 / Loop 1 — final TV professional-parity audit

Date: 2026-07-15  
Scope: latest `<tv-project>` tree, offline TV app only  
Method: every intended TV feature was compared with mature local-media and
streaming TV applications for discoverability, focus continuity, truthful
state, bounded recovery, remote-only operation and lifecycle ownership. The
canonical player, seek-focus behavior and essential/More hierarchy received a
fresh behavioral audit. Security-only findings and claims requiring physical
hardware, services or deployment are excluded.

| ID | Feature / intended behavior | Mature professional pattern | Current parity, discrepancy, severity/impact/root cause/evidence |
|---|---|---|---|
| C6TV-01 | Home discovery and resume | Stable Continue Watching/recent rails with progress, availability and non-destructive clearing. | Aligned. Local/remote identity and cutoff-based rail clearing preserve media, history and progress (Home rail and remote-recent contracts). |
| C6TV-02 | Internal/USB discovery | Incremental, cancelable, generation-owned indexing retains the last usable catalog. | Aligned. Checkpoints, limits, stale-result rejection and storage reconciliation remain covered by scan/storage tests. |
| C6TV-03 | Library | Search, filter, sort, facets, paging, grouping and honest empty states work entirely by D-pad. | **P2 fixed in this formal pass.** Previous/Next changed the page, rerendered, then called `focusFirst`, which selected an unrelated top-level action rather than the activated pager. Impact: repeated paging required rediscovering the controls and felt like lost focus. Root: pagination carried offset but no logical focus target. `focusPagedResult` restores the same enabled direction, the remaining boundary control, or first result (`js/app.js:171,224`; Cycle 6 parity behavior test). |
| C6TV-04 | Details and file management | Resume/restart, favorite/watched, queue, rename, delete and thumbnail recovery own busy/error/focus state. | Aligned. Stable media identity and route-safe mutation feedback remain covered by product/storage contracts. |
| C6TV-05 | Sources | Desktop/phone discovery and nested browsing expose loading, offline, cached, empty, paging, search, retry and compatibility state. | **P2 fixed with C6TV-03.** Source Previous/Next rendered an intermediate loading view and later called `focusFirst`, permanently losing the activated pager after the bounded asynchronous request. `pendingSourcePageFocus` is consumed by the request that owns it; the authoritative success restores a valid pager/content target, stale generations remain inert, and errors use the existing retry-safe fallback (`js/app.js:10,224,285`). Source preparation still selects validated phone URL or desktop source/path input. |
| C6TV-06 | Compatibility and preparation | Direct-play inspection and durable preparation offer original/prepare/save/retry/cancel/background choices without losing intent. | Aligned. Source-aware request construction, bounded start/poll/cancel and prepared-queue recovery remain covered by preparation tests. |
| C6TV-07 | Up Next and in-player queue | Queue opens on useful content, preserves the edited row/action, supports play/reorder/remove/clear/previous/history and disables impossible moves. | Aligned in the authoritative tree. Original Loop 1 fixed in-player entry/mutation focus; the later formal Cycle 5 discrepancy pass also made page-level current/upcoming/history removal neighbor-aware. These later-tree changes are preserved, not re-attributed to this pass (`queueRemovalFocus`, `showPlayerQueueMenu`; queue behavior tests). |
| C6TV-08 | Queue completion and failures | Repeat/advance countdowns are cancelable; unavailable items offer retry/skip/remove while retaining playback context. | Aligned. Countdown ownership, completion state and unavailable recovery remain covered by queue contracts. |
| C6TV-09 | Core player and discoverability | Compact auto-hiding chrome exposes essential transport, timeline and queue actions; labels teach D-pad behavior without obscuring video. | **P3 fixed.** The canonical eight-control row was correct, but its hint named only Up/More and did not reveal Left/Right timeline seek or Select play/pause. The concise hint now names all three interactions while advanced choices remain under More (`js/app.js:531`). |
| C6TV-10 | Seek/focus persistence | D-pad preview/commit, physical media seek and button seek retain the exact action/timeline/menu selection. | Aligned in the authoritative tree. The systemic reveal fallback preserves live ownership, later attempt guards reject stale AVPlay seek callbacks, and all six hardware transport keys operate inside menus without replacing a non-terminal menu selection. Hidden chrome alone establishes the relevant fallback. |
| C6TV-11 | Essential/More hierarchy | Essential controls remain one row; Audio, Subtitles, Repeat, Speed, Aspect and Info form a parent-aware advanced hierarchy. | **P2 fixed.** Back from Audio/Subtitles/Info cleared the entire menu and selected the base More button instead of unwinding one layer; Media Info's Close did the same, and successful track selection also lost the parent context. Root: every submenu reused top-level `closeTrackMenu`. `returnFromPlayerMenu` now restores the corresponding Audio/Subtitles/Info choice in Playback options, while Queue/More still close to their base controls. Track dialogs also receive deterministic accessible names (`js/app.js:607,609-613,618`). |
| C6TV-12 | Audio tracks | Current track, language/codec labels, per-title/default preferences and isolated selection failure are explicit. | Aligned after C6TV-11. Selection now returns to the Audio parent option; unavailable single-choice state remains honestly disabled. |
| C6TV-13 | Subtitles and cache | Embedded/external/off, language/forced/CC labels, sync, validation, mapping, retry and bounded user-clearable cache are available. | Aligned after C6TV-11 and later focus work. Subtitle selection returns to its parent, subtitle-sync reconstruction restores the exact enabled −0.5s/Reset/+0.5s action, and parser/mapping/cache failure-isolation contracts remain passing. |
| C6TV-14 | Player information | Container, duration, codecs, resolution, frame rate, language, channels, sample rate and bitrate are useful or Unknown. | Aligned. Media Info is named and now returns to its exact parent option. |
| C6TV-15 | Resume, completion and return | Timed/background checkpoints, completion clearing, replay and exact route/focus restoration survive lifecycle changes. | Aligned. Player lifecycle, queue completion and remote-recent tests remain passing. |
| C6TV-16 | Playback recovery | Prepare/buffer stalls and decode/network failures are attempt scoped, classified and recoverable without losing title/queue context. | Aligned. Watchdogs and retry/back/prepare/network recovery remain bounded and covered by playback tests. |
| C6TV-17 | System transfers | Capacity admission, reservation, FIFO ownership, immutable destination, progress, verification, cancel and retry are truthful. | Aligned. Transfer admission and professional parity contracts cover preflight through terminal settlement. |
| C6TV-18 | Direct/resumable transfers | Checkpoints, exact offsets, integrity, reconnect, partial cleanup and deletion exclusion handle interruption safely. | Aligned. Direct-resume state and behavioral contracts remain passing. |
| C6TV-19 | Transfer activity/history | Active rate/ETA, queued position, partials, canonical history and retry metadata remain visible and actionable. | Aligned. Progress/status and history enhancement contracts remain passing. |
| C6TV-20 | Storage and bulk management | Per-root capacity/reservations/destination, disconnected gating, selection projection and partial-failure detail support safe cleanup/move/copy. | Aligned. Storage availability/destination/operation and subtitle-cache management tests remain passing. |
| C6TV-21 | Devices | Connected names and live/cached/offline state are distinguished, with bounded refresh and Browse actions. | Aligned. Request authority and validated device snapshots remain covered by multi-sender/device contracts. |
| C6TV-22 | Settings and network health | Playback defaults, endpoint/reset, diagnostics, cache and local throughput/headroom have named reversible actions and bounded feedback. | Aligned. Connectivity, diagnostic and network-assessment contracts remain passing. |
| C6TV-23 | Diagnostics and triage | Structured bounded logs expose cause/context/correlation, upload health and manual retry for rapid root cause. | Aligned, including the concurrently landed later-loop schema-v1 envelope, redaction, correlation, deduplication and global failure capture. That later provenance is preserved rather than claimed as a Loop 1 finding (`js/structured-logging.js`; structured logging contract). |
| C6TV-24 | Global D-pad, Back, background and exit | Every visible action is focusable or disabled; Back unwinds one layer; background/exit checkpoint state and release owned resources. | Aligned after C6TV-03/05/07/11. Player submenus unwind one layer, queue and paged browse mutations retain useful targets, global modal/page Back remains layer-first, and lifecycle shutdown remains explicit. |
| C6TV-C1 | Chapters and frame-accurate preview | Native chapter/frame extraction or server-supplied metadata. | Excluded platform constraint: AVPlay exposes neither chapter inventory nor frame-at-time extraction. |
| C6TV-C2 | Always-on TV server/background receiver | A service independent of foreground packaged-app lifecycle. | Excluded platform constraint for the Tizen web-app architecture. |
| C6TV-C3 | Universal codec/HDR/removable-storage guarantee | Hardware/firmware/content negotiation plus physical acceptance. | Excluded platform/content variability; probe/preparation and hardware acceptance remain required. |

## Canonical player and focus re-audit

The player still has exactly one `playerMarkup` declaration. Its persistent row
contains Previous, −10s, Play/Pause, +10s, Next, Up Next, More and Close; no
advanced control remains in the base renderer. The timeline is a named slider,
Up selects it, Left/Right preview and commit seek, and Select toggles playback.
The visible hint now teaches those commands. Media Rewind/Fast-forward works
with chrome hidden or visible and preserves action, timeline or menu identity.

Playback options contains current-value Audio, Subtitles, Repeat, Speed, Aspect
and Media Info entries. Audio/Subtitles/Info are children of that menu: Back,
the Info return button and successful track selection now reconstruct Playback
options with the exact parent entry focused. Playback-options Back returns to
the base More control, while queue Back returns to Up Next. Thus every Back
press removes exactly one visible layer.

The in-player queue now opens on the first playable queue action rather than
Close. Reordering reconstructs the menu around the same queue ID and action;
removal chooses the next row or previous row; clearing an empty queue chooses
Close. Disabled move boundaries are skipped by D-pad navigation. Play-now still
preserves player context while promoting the selected stable queue reference.

The latest player also treats dedicated transport keys as global while a menu
is open: Stop, Play, Pause, Play/Pause, Rewind and Fast-forward execute before
menu navigation returns. Play/Pause/seek retain the highlighted option, while
Stop intentionally closes playback. Later attempt-scoped seek and structured
logging changes were inspected and preserved as authoritative later-loop work.

Library and Source pagination now follow the same logical-focus rule as queue
and player reconstruction. A completed page change restores the activated
Previous/Next control when it remains enabled, otherwise the opposite boundary
control, otherwise the first result. Source pagination carries that intent
across its loading request only for the owning generation.

## Mandatory post-fix re-audit

The formal pass independently reconciled every ledger row against the latest
shared tree instead of trusting the earlier Loop 1 report. It preserved the
original parent-aware player menu and in-player queue improvements, plus later
page-level queue removal, systemic player focus, subtitle-sync focus,
attempt-scoped seek and structured logging changes. Those are named as
authoritative later provenance rather than new Loop 1 findings.

The evidenced new gap crossed both local and remote browse pagination. The
adjacent audit tested preferred enabled focus, an unavailable next/previous
boundary, content fallback, loading settlement, stale request replacement and
error fallback. The source intent is captured before the loading render and
cleared immediately, so unrelated folder/search loads cannot inherit it; stale
callbacks already fail the request-generation check before focus mutation.

The player pass repeated initial focus, nested Back, all hardware transport
keys inside menus, hidden/visible seek, timeline commit, queue entry/reorder/
remove/clear, subtitle sync and stale AVPlay callbacks. The library/source,
storage, preparation, transfers, devices, diagnostics and lifecycle suites were
then repeated. The second complete 24-feature comparison found no further
material offline professional-parity gap.

## Verification

- `for f in js/*.js; do node --check "$f"; done` passes 7/7 current JavaScript
  files on both stable post-fix gates.
- Focused behavior tests execute nested-menu parent return, queue initial/move/
  remove focus, visible/hidden seek, timeline commit and media-key paths.
- Canonical-player tests confirm one renderer, exactly eight essential controls
  and advanced choices only under More.
- Focused queue, track/subtitle, preparation/source, transfer, storage,
  diagnostics, connectivity and lifecycle contracts pass.
- Focused pagination behavior verifies preferred, boundary and content fallback
  plus source request-owned restoration.
- `for f in webUnitTest/*.test.js; do node "$f"; done` passes all 43/43 test
  files twice after fixes. The source/test mtime-manifest hash remained
  `00b34fe736d7e8850002393edcabecf3dee9ad36112fca122d327237ee9ce2c5`
  before and after the second gate.
- No TV, phone, LAN, USB, deployment target or external service was contacted.

This worker completes Cycle 6 / Loop 1 only. The primary orchestrator retains
ownership of later orchestration and deployment decisions.
