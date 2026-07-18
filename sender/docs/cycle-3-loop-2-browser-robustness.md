# Cycle 3, loop 2 — browser/desktop per-feature robustness

Date: 2026-07-15  
Scope: the `sender/` component, offline and loopback-only. Security-only issues, TV/Android work, ADB, LAN deployment, devices, and external services are excluded.

## Method

Every browser/desktop feature was stress-traced across valid and invalid states, cancellation, recovery, async races, lifecycle/visibility/unload, persistence corruption, focus continuity, accessibility, bounded resources, and honest feedback. A Material finding must be fixed at its root and directly verified; a green happy path alone does not close this loop.

## Every-feature robustness matrix

| ID | Feature / stress dimension | Robust professional behavior | Exact current implementation / root cause | Severity / impact | Resolution | Verification |
|---|---|---|---|---|---|---|
| C3L2-B01 | File identity read deadline/cancellation | File fingerprint work settles within a bound; removing a row releases its preflight slot immediately even if a filesystem read never resolves. | Root fixed: `promiseWithDeadline()` bounds sampled reads and `performInspection()` races cancellation independently (`public/app.js:165,301-308,648-684`). | **High · Material → Resolved.** | A hung handle becomes an actionable read failure; canceled rows release their worker without awaiting the abandoned read. | Real Chromium never-resolving `arrayBuffer()` deadline/recovery flow. |
| C3L2-B02 | Semantic persisted-state validation | Parsed history, resume, and diagnostic-health records must be safe and meaningful for every later consumer. | Root fixed: complete record invariants now cover history, checkpoints, and diagnostic health (`public/app.js:128-130`). | **High · Material → Resolved.** | Semantically invalid JSON is reset through the existing attributed recovery path. | Real Chromium startup with invalid dates/states/sizes/checkpoints/health values. |
| C3L2-B03 | Unload protection for skipped work | Any retained file that can still be retried warns before page loss. | Root fixed: unload policy warns for every retained non-complete row (`public/batch-policy.js:72-76`). | **Medium · Material → Resolved.** | Skipped-but-retryable rows cannot be silently discarded on close. | Focused queued/skipped/complete policy assertions plus Chromium unload flow. |
| C3L2-B04 | Queue destructive-action focus | Clear/remove never leaves keyboard focus inside a hidden or detached row. | Root fixed: keyed restoration falls back to the file picker and Clear explicitly focuses it (`public/app.js:630,1599-1611`). | **Medium · Material → Resolved.** | Keyboard position remains stable after the final destructive action. | Real Chromium Clear-all focus assertion. |
| C3L2-B05 | Native auto-advance / visibility lifecycle | A fresh native offer re-arms completed batch flow; hidden tabs never start a browser-owned delivery. | Root fixed: late native offers re-arm completion, disconnected offers are rejected, policy/timer check visibility and connection intent, and hidden-idle lifecycle clears countdowns (`public/app.js:744-771,881-894,1549-1555`; `public/batch-policy.js:32-36`). | **High · Material → Resolved.** | Native batches resume only on a live intended visible route. | Focused hidden-policy assertion and real Chromium late-offer auto-start. |
| C3L2-B06 | Range-stream abort and completion | Abandoned clients stop file I/O immediately; completion logs represent finish/abort, not pipe start; zero-byte files serve cleanly. | Root fixed: `serveRangeFile()` resolves only on finish/abort, rejects stream errors, destroys aborted reads, and supports zero bytes; `/media` destroys on client close (`server.js:341-359,411,476,521`). | **High · Material → Resolved.** | Diagnostics reflect terminal transport outcome and abandoned streams stop consuming file I/O. | Source-root zero-byte subtitle regression, integration media coverage, full server suite. |
| C3L2-B07 | Replaced WebSocket message isolation | Only the current socket may mutate connection/peer/transfer UI. | Root fixed: each message handler verifies its captured socket is still `ws` and logs ignored stale input (`public/app.js:1015-1018`). | **High · Material → Resolved.** | Buffered messages from a replaced route cannot mutate the new session. | Direct contract assertion plus full real-socket Chromium flow. |
| C3L2-B08 | Rescan partial failure / persisted scan shape | One disappearing/unreadable nested directory produces an honest partial scan; malformed persisted scan metadata recovers deterministically. | Root fixed: nested failures increment `unreadableDirectories`, persist `partial`, and continue; registry and browser schemas validate all scan fields and UI exposes skipped counts (`server.js:73-82,155-163`; `public/app.js:191-196,224-229`). | **Medium · Material → Resolved.** | Useful results survive isolated folder failures; corrupt metadata follows deterministic backup recovery. | Source-root partial-scan and semantic-lastScan recovery tests; full Chromium source flow. |
| C3L2-B09 | Source request states/races | Validate/list/add/rename/rescan/remove settle, reject stale generations, preserve drafts/focus, and correlate failures. | Conformant after prior loops at `public/app.js:160-273,1660-1730`. | Conformant. | Retain. | Chromium source timeout/schema/race/focus suite. |
| C3L2-B10 | Source registry persistence | Atomic primary/previous, quarantine, stable IDs, and exact runtime readiness survive restart. | Conformant except nested `lastScan` root B08. | Conformant subject to B08. | Retain. | Source-root restart/corruption suite. |
| C3L2-B11 | Selection/drop/capacity | Unsupported/empty/duplicate/capacity outcomes are actionable; active and outside-target drops cannot navigate. | Conformant after C3/L1 at `public/app.js:695-714,1570-1585`. | Conformant. | Retain. | Policy and Chromium drop/selection. |
| C3L2-B12 | Preflight metadata/thumbnails | At most three probes run; stale/canceled work cannot mutate rows; Retry actually retries. | Conformant except unbounded identity root B01. | Conformant subject to B01. | Retain. | Chromium thumbnail/revoked handle tests. |
| C3L2-B13 | Queue reorder/retry/skip/remove | Stable item identity, scroll, focus, action state, and current-row locking survive async renders. | Conformant except empty-queue focus root B04. | Conformant subject to B04. | Retain. | Chromium queue interactions. |
| C3L2-B14 | Connection start/stop/reconnect | Connect, Stop looking, Disconnect, timeout, background recovery, and fresh-offer invalidation settle once. | Conformant after C3/L1 except stale message root B07. | Conformant subject to B07. | Retain. | Chromium real/fake socket flows. |
| C3L2-B15 | WebRTC negotiation/recovery | Candidate ordering, route generations, busy retry, disconnect grace, and bounded recovery reject stale work. | Conformant at `public/app.js:891-1305`; async peer work is generation-bound. | Conformant. | Retain. | Policy/integration/browser signaling tests. |
| C3L2-B16 | Attempt/protocol correlation | Late/duplicate statuses cannot affect a replacement attempt; progress is monotonic and terminal state is one-shot. | Conformant at `public/app.js:310-323,1101-1148`. | Conformant. | Retain. | Policy/integration/Chromium terminal tests. |
| C3L2-B17 | Native progress/pause/cancel | Acceptance/progress inactivity, pause/resume control, cancel confirmation, and retry are bounded. | Conformant after C3/L1 progress watchdog at `public/app.js:1101-1148,1430-1528`. | Conformant. | Retain. | Chromium stall/pause/cancel/retry. |
| C3L2-B18 | Browser-direct stream/checkpoint | Chunking/backpressure/recovery/hash/receipt are bounded and checkpoint-safe. | Conformant after C3/L1 backpressure deadline at `public/app.js:1306-1401`. | Conformant. | Retain. | Direct-resume and policy tests. |
| C3L2-B19 | Batch countdown | Auto-advance is optional, cancelable, and starts only for a ready next item. | Readiness is conformant after C3/L1; native/visibility rearm gap isolated in B05. | Conformant subject to B05. | Retain. | Policy and Chromium batch tests. |
| C3L2-B20 | Resume persistence | Seven-day checkpoint pruning, content identity, corruption recovery, and terminal clearing prevent false resume. | Conformant subject to validator root B02. | Conformant subject to B02. | Retain. | Direct-resume and Chromium storage tests. |
| C3L2-B21 | History/preferences/diagnostic persistence | Bounded local records survive when possible and expose read/write/recovery degradation. | Conformant subject to semantic validation B02. | Conformant subject to B02. | Retain. | Chromium quota/corruption/reload. |
| C3L2-B22 | Diagnostics upload/export | Cursor, batching, retry, deadlines, combined export, fallback, and source correlation remain truthful. | Conformant at `public/app.js:351-404,1638-1660` and server collector/export. | Conformant. | Retain. | Policy/integration/Chromium diagnostics. |
| C3L2-B23 | Catalog/search/subtitles | Pagination/search caps, traversal boundaries, unreadable-entry isolation, subtitles, hashes/probes/thumbnails remain bounded. | Conformant except shared range helper B06. | Conformant subject to B06. | Retain. | Integration catalog/media coverage. |
| C3L2-B24 | Media work/preparation | Expensive jobs deduplicate, overload retryably, persist/recover, verify output, and shut down cleanly. | Conformant in `work-queue.js`, `server.js`, and `media-prepare.js`. | Conformant. | Retain. | Full Node preparation/work-queue suites. |
| C3L2-B25 | Accessibility/responsive feedback | Semantic progress, live-region discipline, reduced motion, focus continuity, and mobile layout remain usable in degraded states. | Conformant except destructive focus root B04. | Conformant subject to B04. | Retain. | Real Chromium accessibility/mobile/zero-error gate. |
| C3L2-B26 | Browser lifecycle/background honesty | Staged work is protected, hidden idle signaling suspends, foreground recovery is bounded, and tab-owned transfer limits are honest. | Conformant except skipped unload B03 and hidden countdown B05. | Conformant subject to B03/B05. | Retain. | Policy and Chromium lifecycle. |
| C3L2-B27 | Server shutdown/diagnostics | WebSockets, preparation, HTTP shutdown, force timeout, and structured terminal records settle once. | Conformant except streaming settlement evidence B06. | Conformant subject to B06. | Retain. | Full integration/process suite. |
| C3L2-B28 | APK artifact boundary | Browser server serves an existing artifact without invoking Android build/deploy. | Conformant; Android/device operations remain excluded. | Accepted boundary. | Retain. | Integration where artifact exists. |

## Completion gate

All eight Material rows are Resolved with root-cause fixes and focused evidence.

## Mandatory post-fix re-audit

The final tree was re-read feature by feature after the fixes, including each changed function's callers and adjacent state transitions.

- B01 adjacent check: begin-time identity confirmation uses the same bounded sampler, and rejected cached promises are evicted so Retry performs fresh I/O. Cancellation resolves the preflight worker independently; a late abandoned read cannot mutate the removed row.
- B02 adjacent check: validators run before any renderer, resume match, or diagnostic arithmetic. Invalid values take the existing attributed reset path; ephemeral health notices are still deliberately removed on restore.
- B03/B04 adjacent check: completed work remains warning-free because terminal rows are removed (and policy explicitly excludes `complete`); keyed reorder focus remains unchanged, while only an emptied queue falls back to the picker.
- B05 adjacent check: disconnected offers cannot repopulate a route after Disconnect; hidden idle transition cancels the countdown; the timer rechecks visibility, intent, connection, file, active state, and suspension before beginning.
- B06 adjacent check: HEAD and zero-byte responses settle on `finish`; range 416 includes `bytes */0`; prepared/subtitle callers log returned outcome/bytes; media abort destroys its read stream and terminal logging remains one-shot.
- B07 adjacent check: `onopen`, `onclose`, and `onmessage` are all route-identity/lifecycle fenced. No stale message reaches peer or transfer dispatch.
- B08 adjacent check: the root folder is still validated before scan, isolated nested failures are partial rather than fatal, the 50,000-entry cap remains effective, and registry backup recovery handles invalid nested metadata before UI exposure.

No additional Material discrepancy remained. The 20 retained/accepted rows remained conformant under their listed stress dimensions.

## Final verification

- `node --check public/app.js && node --check server.js` — passed.
- Focused `node test/batch-policy.test.js && node test/source-roots.test.js` — passed, including hidden auto policy, retained skipped-work warning, nested partial rescan, semantic registry recovery, and zero-byte subtitle serving.
- `npm test` — passed: batch policy, bounded work queue, 15 media compatibility cases, preparation and restart recovery, resumable direct-transfer contracts, source registry, and integration.
- `npm run test:browser` — passed against real headless Chromium/CDP: source management, native/direct lifecycle, auto-advance, deadlines, queue/focus, history/persistence recovery, diagnostics, accessibility, responsive layout, and zero browser exceptions/errors.
- Browser structured diagnostics identify this final tree as `browser-0.6.6`.

The browser automation skill's preferred CLI was unavailable in this workspace; the repository's real Chromium/CDP harness supplied equivalent browser execution, DOM interaction, accessibility inspection, screenshots, and console/exception gating.
