# Cycle 5 / Loop 2 — TV per-feature robustness audit

Date: 2026-07-15  
Scope: latest `<tv-project>` tree, offline TV app only  
Method: every intended TV feature was checked against professional resilience
patterns: bounded async work, stale-result authority, cancellation, persistence
failure, lifecycle ownership, truthful terminal feedback and D-pad recovery.
Security-only observations and claims requiring hardware, services or
deployment are excluded.

| ID | Feature | Robustness comparison | Severity, impact, root cause and exact verification |
|---|---|---|---|
| C5R-01 | Home / recents | Local/remote identities, availability, progress and independent rail clearing survive stale sources and empty state. | Aligned (home-rail, remote-recent and availability tests). |
| C5R-02 | Internal/USB indexing | Generation-scoped incremental traversal, checkpoints, cancellation, limits and prior-library retention prevent stale or blocking scans. | Aligned (incremental scan/storage tests). |
| C5R-03 | Library state | Query/filter/sort/facets/paging are normalized, guarded and focus-restored after rerender. | Aligned (library speed/parity and guarded-persistence contracts). |
| C5R-04 | Details/file mutation | Rename/delete/preview mutations use owned busy state, stable identity and route-safe terminal feedback. | Aligned (product/storage contracts). |
| C5R-05 | Sources/browsing | Generation checks rejected stale results and error/retry UI existed, but roster/catalog, compatibility probe and integrity lookup could remain pending forever. | **P1 fixed.** A silent House Courier or phone route could strand Sources on Loading, leave compatibility choices unresolved or keep Save disabled indefinitely. Root: raw Fetch has no native timeout. All four workflows now use `fetchWithTimeout` at 10–12 seconds and flow through their existing fallback/error/focus paths (`js/app.js:254,266,277-278`). |
| C5R-06 | Compatibility/preparation | Durable jobs, generation authority and retry/cancel existed, but start, status and cancellation HTTP requests were unbounded. | **P1 fixed.** A hung start left “Sending to Panther”; a hung poll prevented the five-failure terminal policy; a hung DELETE left “Canceling…”. Start/cancel are bounded to 15 seconds and polling to 10 seconds (`js/app.js:248-250`). Deferred pre-acceptance cancel remains owned by `mergePreparationResult`. |
| C5R-07 | Up Next/history | Normalized immutable transitions, bounded restore, availability gating and focus-preserving mutation handle malformed or missing media. | Aligned (queue state/contracts). |
| C5R-08 | In-player queue | Menu reconstruction, stable queue IDs and disabled boundaries prevent stale action targets. | Aligned (player queue contracts). |
| C5R-09 | Core player | Attempt-scoped prepare/buffer watchdogs bound AVPlay stalls, but relative seek forced focus to −10s/+10s and the persistent overlay exposed thirteen same-weight controls across the video. Broader physical acceptance then reported that pressing any player button could reset the highlight, and a retry raised `ReferenceError: revealPlayerControlsPreservingSelection is not defined` from `seekBy`. | **P1 fixed systemically.** The direct seek root was `seekBy` calling `showPlayerControls(back/forward)`, but the broader root was `showPlayerControls(preferred)` unconditionally calling `focusPlayer(preferred)` for every caller. Play/pause, prepare completion, buffering, hardware media actions and ordinary control activation could therefore overwrite any other valid action, timeline or menu selection. `showPlayerControls` now treats `preferred` strictly as a fallback when no connected, player-owned element is selected; every caller shares that rule. Relative/timeline seek adds exact restoration, while hidden/no-selection chrome still receives an intentional fallback. The runtime failure was a patch/bundle-order defect: the call shipped in the initialized player path without its helper available in that closure. Player markup/helpers are now canonical in-bundle declarations before consumers, with executable legacy-context coverage. The compact overlay keeps eight essential controls and moves audio, subtitles, repeat, speed, aspect and info into More (`js/app.js:531-539,578,584,602,605-619`; player focus/order tests). |
| C5R-10 | Audio/subtitles/cache | Track-selection failure is isolated; remote cache validates content, deduplicates, bounds storage and truthfully handles delete/persistence failure. Rebuilding the subtitle menu after −0.5s/Reset/+0.5s moved focus to the selected subtitle row. | **P2 fixed.** The rerender had no logical focus key and always chose `.selected`. `openTrackMenu(type, preferred)` now carries the activated sync value across reconstruction and `focusTrackMenu` restores that exact enabled sync control; initial entry still focuses the selected track (`js/app.js:609-612`; playback focus test). |
| C5R-11 | Player information | Invalid track metadata is contained and missing data is honestly Unknown. | Aligned (`safeTrackExtra`, player-info contracts). |
| C5R-12 | Resume/completion/return | Guarded checkpoints, completion clearing, context restoration and lifecycle ownership avoid stale resume state. | Aligned (queue/player/lifecycle contracts). |
| C5R-13 | Playback recovery | Retry/preparation/network actions remain attempt scoped and preserve original media/queue context. | Aligned (watchdog and professional recovery tests). |
| C5R-14 | System transfers | Admission, capacity reservation, immutable destination, verification, retry and terminal queue release remain serialized. Source integrity lookup is now bounded under C5R-05. | Aligned after C5R-05 (transfer admission/parity tests). |
| C5R-15 | Direct resumable transfers | Checkpoint schema, exact byte settlement, integrity, delete exclusion and lifecycle pause cover interruption/race cases. | Aligned (direct-resume contracts). |
| C5R-16 | Transfer activity/history | Active/queued/partial/history states have canonical terminals, retry metadata and bounded persistence. | Aligned (transfer/professional tests). |
| C5R-17 | Storage inventory/destination | Serialized reads, guarded preferences, per-root capacity and disconnected destination blocking are truthful. | Aligned (storage suites). |
| C5R-18 | Bulk storage management | Snapshot selection, collision/capacity checks, operation ownership, progress and partial-failure detail prevent ambiguous mutation. | Aligned (storage operation contracts). |
| C5R-19 | Device roster | Request IDs and route authority rejected stale results, but an unresolved roster fetch left Refresh disabled forever. | **P1 fixed.** Device refresh now settles through success/error after at most 12 seconds (`js/app.js:220`), preserving cached device identity and existing retry UI. |
| C5R-20 | Settings/connectivity | Validated endpoint transition invalidates stale requests, reconnects dependents and guards persistence/reset. | Aligned (connectivity contracts). |
| C5R-21 | Network Health | XMLHttpRequest already has a 20-second timeout, one-shot settlement and route authority. | Aligned (`runNetworkDiagnostic`). |
| C5R-22 | Diagnostics | Queue/backoff/health/manual result existed, but a silent collector kept `logFlushBusy` and Send now busy forever, preventing future flushes. | **P1 fixed.** Diagnostic uploads now time out after 15 seconds, clear busy state, retain the batch and enter existing exponential retry/visible failure (`js/app.js:99`). |
| C5R-23 | D-pad/accessibility/feedback | Named dialogs, semantic progress, focus restoration and honest disabled states now have bounded terminal transitions. All non-destructive player actions preserve a valid highlighted action/timeline/menu option; intentional menu transitions restore a logical destination. | Aligned after the systemic focus fallback and subtitle-sync rerender fixes; behavioral tests cover every `showPlayerControls` preferred caller class, visible/hidden chrome, action, timeline, More and rebuilt submenu states. |
| C5R-24 | Back/background/exit | Generation invalidation, checkpoints and explicit socket/player shutdown prevent late callbacks from taking route/resource ownership. | Aligned. Bounded Fetch requests abort where supported and otherwise settle locally; existing generations reject late results. |
| C5R-C1 | Chapters/frame previews | AVPlay lacks chapter inventory and frame-at-time extraction. | Excluded platform constraint. |
| C5R-C2 | Always-on TV server/background receiver | A Tizen web app cannot provide the requested conventional always-on host service. | Excluded platform constraint. |
| C5R-C3 | Universal codec/HDR/removable-storage guarantee | Firmware, tracks and physical media vary. | Excluded platform/content variability; probing/preparation and hardware acceptance remain required. |

## Playback UX root cause and trigger evidence

The reported focus reset was reproducible from source for relative seeking:
`seekBy(delta)` ended with `showPlayerControls(delta < 0 ? 'back' :
'forward')`; `showPlayerControls(preferred)` unconditionally called
`focusPlayer(preferred)`. The trigger was a visible overlay with any different
action highlighted followed by remote media Rewind/Fast-forward (key 412/417).
The highlighted action changed to −10s/+10s. Clicking −10s/+10s appeared safe
only because the forced target happened to be the button already clicked.

The later “pressing any buttons resets the highlighted buttons” report showed
that seek was only the most visible trigger. `showPlayerControls(preferred)` is
also called after play/pause, AVPlay prepare completion, buffering start,
timeline activation, ordinary player actions, hardware media commands and menu
close. Its former unconditional `if (preferred) focusPlayer(preferred)` meant
any of those events could replace a different highlighted control. The exact
trigger conditions were: playback is active, a valid action/timeline/menu
element is highlighted, and an event calls `showPlayerControls` with a preferred
fallback. The reset does not occur when the preferred target already matches
the highlight, which made the defect appear inconsistent.

The systemic correction is in `showPlayerControls` itself. It snapshots
`document.activeElement` and verifies that it is still contained by both
`modalRoot` and `document.body`; only if that ownership check fails may
`preferred` establish focus. Valid player controls also refresh `playerZone`
and `playerActionIndex` without moving DOM focus. This covers all current and
future callers rather than maintaining an exception list around seek.

The adjacent paths were distinguished before changing behavior:

- D-pad Left/Right (37/39) while the timeline is focused uses `previewSeek` and
  already intends to retain the timeline through preview and commit.
- D-pad Left/Right with hidden controls has no prior selection, so establishing
  timeline focus is the honest fallback.
- Media 412/417 with a visible action should seek without changing that action.
- A player menu previously swallowed 412/417. It now permits relative seek and
  preserves the exact menu option.
- `commitSeek` updates playback/UI but performs no focus mutation.

`revealPlayerControlsPreservingSelection` now captures the live element,
reveals chrome without a preferred target, restores that element if it remains
owned by the player, and uses −10s/+10s or timeline only when no selection
exists. `activatePlayerControl` excludes back/forward from its generic
post-action focus call, removing the second reset path. The persistent overlay
was reduced from thirteen peer controls to eight essential transport/queue
actions; advanced choices moved to the named, remote-operable More menu.

Physical acceptance exposed a separate delivery-order defect after the focus
logic was changed: invoking the new seek path produced
`ReferenceError: revealPlayerControlsPreservingSelection is not defined`.
That condition requires a bundle containing the new `seekBy` call while the
helper is outside or later than the initialized application closure; ordinary
launch/navigation does not execute the failing symbol, so the problem appears
only when relative or timeline seeking reaches the call. The source now has a
single canonical `playerMarkup` declaration (the legacy markup plus late
override were removed), followed by the focus/settings helpers before player
action and seek consumers. The regression test verifies all definitions remain
inside the IIFE, rejects late markup overrides, and executes the shipped helper
and `seekBy` together in a legacy-style VM context. This guards the runtime
symbol contract that lexical call-site assertions did not cover.

## Mandatory post-fix re-audit

The actionable root crossed C5R-05, C5R-06, C5R-14, C5R-19 and C5R-22:
every Fetch-based workflow relied on eventual network settlement. A shared
`fetchWithTimeout` now copies request options, attaches `AbortController` when
the runtime supplies it, produces a classified `REQUEST_TIMEOUT`, and still
settles through a Promise timer on older runtimes. All nine call sites have
explicit 10–15 second bounds and retain their existing generation checks and
terminal recovery behavior. Network Health and subtitle downloads already had
independent native timeouts and were not changed.

The fresh pass specifically rechecked late resolution, lack of
`AbortController`, route changes, preparation cancellation before acceptance,
manual diagnostic retry and source-dialog dismissal. `mergePreparationResult`
already schedules a deferred cancel once a pending job receives its ID, so no
duplicate cancellation request was added. A failed start now clears the stale
`cancelRequested` flag before presenting retry. Late Fetch resolution is
ignored by the helper after settlement and by existing route/generation checks.

The player re-audit then exercised D-pad 37/39 preview/commit, media 412/417,
button-triggered seek, hidden/visible chrome, action focus, timeline focus and
More-menu focus. It found and removed the redundant post-action back/forward
focus in `activatePlayerControl`; without that correction, the new helper could
still be overridden after a clicked seek action. It also verified menu close
returns to More, disabled advanced choices remain inert, the rendered persistent
action list is exactly Previous, −10s, Play/Pause, +10s, Next, Up Next, More and
Close, and auto-hide still prioritizes video. The runtime-order re-audit executes
the exact helper and seek definitions together and proves focus identity is
retained.

The broader follow-up enumerated every `showPlayerControls` and `focusPlayer`
caller. Direct `focusPlayer` calls are now limited to explicit D-pad navigation
or missing-selection fallback. All reveal callers preserve a connected player
or menu selection. Menu reconstruction was audited separately: More restores
repeat/speed/display, Up Next restores the moved item or a deterministic
neighbor after removal, Back restores the parent More/Queue action, and initial
track entry restores the selected track. This pass found one remaining gap:
subtitle sync rebuilt its menu without a logical key. It now restores the exact
−0.5s, Reset or +0.5s control that initiated the rebuild. The complete
24-feature pass found no further material offline TV robustness discrepancy.

## Verification

- `node --check js/app.js` and `node --check js/subtitle-cache.js` passed.
- Dedicated timeout injection verified classified rejection, abort/fallback,
  option preservation, late-result suppression and all nine bounded consumers.
- Behavioral player tests verified focus identity across relative seek,
  timeline preview/commit, media 412/417, button activation, More-menu seeking
  and hidden-control fallback, plus canonical essential-overlay/advanced-menu
  structure and exact persistent-action inventory.
- Caller-wide focus tests invoke the systemic reveal with toggle, timeline,
  queue, More, audio, subtitles and info fallbacks while both a player action
  and a menu option are highlighted; fallback focus occurs only after the
  selection becomes detached.
- Rebuilt-track-menu tests prove subtitle sync restores the exact logical
  −0.5s/Reset/+0.5s control and that initial entry still chooses the selected
  track.
- The Tizen-order regression verified one canonical player-markup definition,
  in-IIFE/before-consumer helper placement and a real relative seek through the
  shipped helper in a legacy-style VM context; a missing helper or late override
  fails the test.
- Focused connectivity, preparation, sources, devices, diagnostics, playback,
  transfer, subtitle and storage regressions passed.
- The complete fail-fast offline `webUnitTest/*.test.js` suite passed 41/41.
- A final quiet syntax and full-suite pass also passed 41/41.
- No TV, phone, LAN, USB, deployment target or external service was contacted.

This worker completes Cycle 5 / Loop 2 only. The primary orchestrator retains
ownership of later cycle/loop dispatch and reconciliation.
