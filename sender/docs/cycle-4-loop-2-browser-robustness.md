# Cycle 4, loop 2 — browser/desktop per-feature robustness

Date: 2026-07-15  
Scope: the `sender/` component, offline and loopback-only. Security-only issues, TV/Android work, devices, ADB, LAN deployment, and external services are excluded.

## Method

Every feature in the latest `browser-0.6.8` tree was stress-traced through valid/invalid input, async replacement, cancellation, timeout, reconnect, offline/visibility lifecycle, persistence corruption/failure, focus, accessibility, resource settlement, and terminal feedback. A Material finding must be fixed at the state-machine root and survive a mandatory adjacent-path re-audit.

## Every-feature robustness matrix

| ID | Feature / stress dimension | Expected robust behavior | Root / impact | Severity | Resolution / exact refs | Verification |
|---|---|---|---|---|---|---|
| C4L2-B01 | Source operation focus through refresh | A pending rename/rescan retains its requested focus until the final enabled replacement exists. | Refresh rebuilt a disabled action, attempted to focus it, and consumed `sourceFocusRequest`; successful completion then had no key to restore. | **High · Material** | **Resolved:** `renderSources()` consumes the key only after focusing an enabled replacement; pending row work retains it, while remove/error still uses deterministic fallback (`public/app.js:252-288`). | Chromium delayed rescan + intermediate Refresh ends on enabled Rescan with partial-result feedback. |
| C4L2-B02 | Batch countdown vs queue mutation | Timer must start only the exact item/transport originally scheduled; reorder/remove cancels, and hidden Stop controls never retain focus. | Up/down/remove could invalidate `nativeOffer` without clearing the timer. Timer rechecked only generic file/connection, so it could start a different item on no transport. | **High · Material** | **Resolved:** countdown captures queue ID and re-evaluates full policy/transport at fire; every queue mutation suspends an active countdown; explicit/natural stop restores focus to Send/Pause (`public/app.js:778-813,1670-1695`; `batch-policy.js:32-36`). | Policy `sameItem` regression, focused source contracts, full native auto-advance Chromium flow. |
| C4L2-B03 | Native readiness vs peer/socket departure | Idle native readiness is valid only while its TV/signaling route is present; replacement TV needs a fresh handoff. | `peer-left` and signaling close changed connection state but retained `nativeOffer`; when a TV returned, Send could use an expired token/address. | **High · Material** | **Resolved:** idle peer/socket departure clears native offer and countdown; active native transfer remains untouched because system delivery may continue (`public/app.js:1025-1042,1110-1128`). | Real Chromium closes TV after a ready offer, proves Send disables, reconnects replacement TV, and requires fresh callback. |
| C4L2-B04 | File admission | Unsupported/empty/duplicate/capacity states settle with bounded feedback. | Conformant. | Conformant | Retain. | Policy/Chromium. |
| C4L2-B05 | Identity/preflight | Three-worker inspection, timeout, cancellation, cache eviction, and retry cannot hang or mutate removed rows. | Conformant. | Conformant | Retain. | Chromium hung/revoked files. |
| C4L2-B06 | Queue actions | Reorder/retry/skip/remove/clear preserve identity, scroll, active lock, and focus. | Conformant after B02 timer fencing. | Conformant subject to B02 | Retain. | Chromium. |
| C4L2-B07 | Unload/session loss | Every retained row and active transfer warns; empty/completed sessions do not. | Conformant. | Conformant | Retain policy. | Policy/browser. |
| C4L2-B08 | Offline connect/recovery | Offline attempts suspend; online transition resumes once without consuming outage time. | Conformant after C4/L1. | Conformant | Retain. | Chromium fake socket. |
| C4L2-B09 | Socket replacement | Open/error/close/message from stale sockets settle once and cannot mutate current route. | Conformant. | Conformant | Retain. | Fake/real sockets. |
| C4L2-B10 | Native route admission | Malformed/disconnected/replacement callbacks fail closed; IPv6/token encoding remains correct. | Conformant after C4/L1; departure root isolated in B03. | Conformant subject to B03 | Retain. | Chromium/direct contract. |
| C4L2-B11 | WebRTC negotiation | Candidate/description generations, busy receiver, disconnect grace, and bounded retry reject stale work. | Conformant. | Conformant | Retain. | Policy/direct/browser. |
| C4L2-B12 | Attempt/status correlation | Late/duplicate/regressing/invalid statuses cannot resurrect or consume replacement work. | Conformant. | Conformant | Retain. | Policy/Chromium. |
| C4L2-B13 | Native pause/cancel/progress | Control confirmation, progress inactivity, cancel timeout, and retry settle with honest state. | Conformant. | Conformant | Retain. | Chromium. |
| C4L2-B14 | Direct stream/checkpoint | Read/send/backpressure/hash/receipt/recovery waits are bounded; pause/cancel generations stop stale work. | Conformant. | Conformant | Retain. | Direct contract/browser. |
| C4L2-B15 | Batch continuation | Readiness, visibility, offer arrival, countdown, mutation, and stop focus remain race-safe. | Conformant after B02. | Conformant subject to B02 | Retain. | Policy/Chromium. |
| C4L2-B16 | Transfer history | Terminal one-shot records, semantic restore, bounded size, clear persistence/focus survive failure. | Conformant. | Conformant | Retain. | Chromium corrupt/quota/focus. |
| C4L2-B17 | Resume/preferences persistence | Corruption resets with attribution; rejected promises retry; checkpoint identity/pruning/clearing remain deterministic. | Conformant. | Conformant | Retain. | Direct + Chromium. |
| C4L2-B18 | Browser diagnostics | Bounded events, cursor, single-flight upload, deadlines, retry, fallback export, and persistence health settle. | Conformant. | Conformant | Retain. | Policy/integration/browser. |
| C4L2-B19 | Source request parsing/deadlines | Header/body timeout, invalid JSON/schema, stale generations, and newer drafts cannot be overwritten. | Conformant. | Conformant | Retain. | Chromium. |
| C4L2-B20 | Source admin serialization | Validate/add/rename/rescan/remove remain one coherent busy surface across input and refresh. | Conformant after C4/L1; focus root isolated in B01. | Conformant subject to B01 | Retain. | Chromium delayed operations. |
| C4L2-B21 | Source registry persistence | Atomic primary/previous, quarantine, tombstones, stable IDs, invalid nested metadata, and runtime readiness recover. | Conformant. | Conformant | Retain. | Source-root suite. |
| C4L2-B22 | Rescan/cache invalidation | Nested failures remain partial, cap is honest, removed sources stop new resolution, stale work cannot repopulate caches. | Conformant. | Conformant | Retain. | Source/work queue. |
| C4L2-B23 | Catalog/search/subtitles | Traversal, pagination/caps, unreadable entries, subtitles and zero-byte/range paths settle safely. | Conformant. | Conformant | Retain. | Integration. |
| C4L2-B24 | Probe/hash/thumbnail work | Same-key dedupe, bounded queues, overload response, cache generations, and failures settle. | Conformant. | Conformant | Retain. | Work/integration. |
| C4L2-B25 | Preparation pipeline | Submit/reuse/overload/cancel/restart/corruption/verification/cleanup are bounded and crash-safe. | Conformant. | Conformant | Retain. | Preparation suites. |
| C4L2-B26 | Media/download/export streaming | Finish/error/client-abort stop resources and produce truthful one-shot diagnostics. | Conformant. | Conformant | Retain range/concatenated/media helpers. | Integration. |
| C4L2-B27 | Accessibility/responsive/focus | Busy/disabled semantics, live-region discipline, destructive/timer focus, reduced motion, and mobile width remain usable. | Conformant after B01/B02. | Conformant subject to B01/B02 | Retain. | Chromium AX/mobile/zero-error. |
| C4L2-B28 | Lifecycle/boundaries | Visibility/offline/unload/shutdown are honest; browser background and artifact boundaries are not overstated. | Conformant. | Accepted boundary | Retain. | Browser/integration. |

## Completion gate

All three Material findings are resolved with focused evidence.

## Mandatory post-fix re-audit

Every changed function and adjacent terminal/error/lifecycle caller was re-read after implementation.

- B01: a disabled replacement no longer consumes the saved focus key; repeated intermediate refreshes retain it. Success focuses the final enabled action, remove falls back to Refresh, operation failure clears the key, and a failed final refresh now also clears latent focus state and focuses Refresh rather than surprising a later refresh.
- B02: queue mutation clears and suspends the timer before changing selection/offer state. The callback independently checks preference, suspension, visibility, connection intent, exact queue identity, current item readiness, transport readiness, and active state. Generic countdown clearing now moves focus away from a disappearing Stop control; a valid natural start then advances focus to Pause.
- B03: idle `peer-left` and current-socket close clear readiness and countdown, while an active native delivery deliberately retains its system route. Re-audit added terminal cleanup: if that active attempt later errors/cancels while disconnected, its retained offer is cleared before any replacement TV can enable Retry. Successful completion already clears it.

No additional Material discrepancy remained. All 25 retained/accepted rows remain conformant under their listed stress paths.

## Final verification

- `node --check public/app.js && node --check server.js` — passed.
- Focused batch policy and direct/native source contracts — passed.
- `npm test` — passed: policy, work queue, 15 media cases, preparation/recovery, direct resume, source registry, and integration.
- `npm run test:browser` — passed in real headless Chromium/CDP: delayed source refresh/focus, real TV departure and replacement, fresh native offer gating, batch/native transfer flow, persistence/diagnostics, accessibility/mobile, and zero browser errors.
- Final structured browser diagnostics identify this tree as `browser-0.6.9`.

The preferred browser CLI was unavailable; the repository's real Chromium/CDP harness provided equivalent navigation, interaction, accessibility inspection, screenshots, and console/exception gating.
