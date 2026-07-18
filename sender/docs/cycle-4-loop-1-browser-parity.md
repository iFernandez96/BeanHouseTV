# Cycle 4, loop 1 — browser/desktop professional parity

Date: 2026-07-15  
Scope: the `sender/` component, offline and loopback-only. Security-only issues, TV/Android work, devices, ADB, LAN deployment, and external services are excluded.

## Method

The latest `browser-0.6.7` implementation was inventoried from the rendered UI, browser state machine, server routes, original requirements, prior findings, and regression suites. Each feature was compared with mature local sender applications: truthful route readiness, deterministic offline recovery, one operation per control surface, receiver-authoritative storage, bounded resource use, accessible feedback, and complete diagnostics. Material parity gaps must be fixed at their root rather than documented as future work.

## Every-feature parity matrix

| ID | Feature | Original intent / mature-app expectation | Latest-tree finding and impact | Severity | Resolution / exact refs | Verification |
|---|---|---|---|---|---|---|
| C4L1-B01 | Offline connection/recovery | Connection intent survives an outage without socket churn; active resumable work restarts promptly when online and offline time does not exhaust retry budget. | `registerSender()` and socket-close retry ignored `navigator.onLine`; route recovery timers could churn or age out while offline, while online only handled idle disconnection. | **High · Material** | **Resolved:** socket creation/open/retry, busy retry, and route retry all gate on online state; offline clears timers and resets active route budget; online explicitly resumes active direct work (`public/app.js:946-965,1018-1080,1130,1599-1600`). | Real Chromium fake-WebSocket flow proves zero offline sockets, actionable feedback, and exactly one online attempt; policy/full transfer regressions. |
| C4L1-B02 | Shared-folder administration serialization | Validate, add, rename, rescan, and remove share one coherent status/focus surface and cannot overlap into misleading UI. | C3 serialized row mutations only. Editing during a pending add re-enabled validation, and add/validate did not keep row actions locked across refresh, allowing status and focus races. | **High · Material** | **Resolved:** `sourceValidationPending`, `sourceAddPending`, and `sourcePendingIds` feed one `applySourceAdminBusy()` state used by renders and every operation settlement (`public/app.js:60-64,252-307,1723-1761`). | Chromium delayed add proves Check/Add/all row actions remain disabled and list stays `aria-busy`; validation/draft/row regressions. |
| C4L1-B03 | Native handoff route admission | A mature native bridge fails closed on malformed callback data, correctly handles IPv4/hostnames/IPv6, encodes the token, and explains unusable readiness. | `beamNativeReady()` concatenated raw address/token into an HTTP URL and treated any values as transport-ready. Invalid input could enable Send with an unusable route; IPv6 literals were malformed. | **High · Material** | **Resolved:** `nativeOfferUrl()` validates the host/token, brackets IPv6 through `URL`, encodes route tokens, invalidates a stale prior offer on malformed replacement, and surfaces actionable feedback (`public/app.js:900-925`). | Chromium malformed initial/replacement callbacks stay disabled with feedback and corrected callback recovers; focused source contract and valid native transfer flow. |
| C4L1-B04 | File admission | Select/drop up to 50 supported nonempty videos with aggregate rejection/capacity feedback. | Current behavior matches mature senders. | Conformant | Retain `public/app.js:721-750`; `batch-policy.js:80-91`. | Policy + Chromium. |
| C4L1-B05 | File identity/preflight | Inspect metadata/thumbnail/content identity with bounded concurrency, cancellation, deadline, and actionable retry. | Current behavior conforms after C3/L2. | Conformant | Retain `public/app.js:306-321,665-720`. | Chromium hung/revoked handles. |
| C4L1-B06 | Duplicate awareness | Warn without destructively suppressing intentional duplicate delivery. | Sample-identical rows are labeled and remain user-controlled. | Accepted mature behavior | Retain. | Chromium queue. |
| C4L1-B07 | Queue operations | Reorder, retry, skip, remove, clear, retain focus/scroll, and prevent active-row mutation. | Current behavior conforms. | Conformant | Retain `public/app.js:599-656,1632-1664`. | Chromium interactions. |
| C4L1-B08 | Queue/session loss | Warn before losing every retained file handle or active transfer, but not an empty/completed queue. | Current behavior conforms. | Conformant | Retain `batch-policy.js:72-76`; browser unload handler. | Policy + Chromium. |
| C4L1-B09 | Connect/stop/disconnect | Intentional controls, single-flight registration, route-owned offer invalidation, and exponential reconnect are explicit. | Current behavior conforms subject to offline root B01. | Conformant subject to B01 | Retain. | Chromium real/fake sockets. |
| C4L1-B10 | WebSocket lifecycle | Replaced/stale sockets cannot mutate current state; close-before-open settles once. | Current behavior conforms. | Conformant | Retain `public/app.js:991-1080`. | Direct contract + Chromium. |
| C4L1-B11 | WebRTC negotiation | Local-only peer route buffers candidates, rejects stale generations, and recovers boundedly. | Current behavior conforms subject to offline root B01. | Conformant subject to B01 | Retain `public/app.js:1180-1345`. | Policy/direct/browser. |
| C4L1-B12 | Native handoff | System HTTP transfer readiness and status/control flow remain route-correlated and actionable. | Current behavior conforms after B03. | Conformant subject to B03 | Retain native flow. | Chromium pause/cancel/retry. |
| C4L1-B13 | Direct media metadata | Filename, size, extension-aware MIME, fingerprint, attempt, and checkpoint identity remain truthful. | Current behavior conforms after C3/L3. | Conformant | Retain `public/app.js:1440-1452`. | Direct contract. |
| C4L1-B14 | Direct stream/resume | Chunking respects negotiation/backpressure; SHA-256, checkpoints, pause, reconnect, and receipt are bounded. | Current behavior conforms subject to B01 recovery. | Conformant subject to B01 | Retain. | Direct + Chromium. |
| C4L1-B15 | Receiver capacity/integrity | TV remains authoritative for free-space admission, checkpoint, final size/hash, and durable placement. | Correct component boundary; browser does not claim capacity it cannot observe. | Accepted boundary | Retain protocol behavior. | Transfer suites. |
| C4L1-B16 | Progress/status | State, percent, rate, ETA, pause/cancel, and semantic announcements stay visible without live-region flooding. | Current behavior conforms. | Conformant | Retain progress UI/state machine. | Chromium AX/progress. |
| C4L1-B17 | Attempt/terminal races | Late, duplicate, uncorrelated, regressing, or invalid statuses cannot resurrect/consume work. | Current behavior conforms. | Conformant | Retain `public/app.js:1136-1178`. | Policy + Chromium. |
| C4L1-B18 | Batch continuation | Optional persisted five-second countdown starts only with ready work on a visible intended route and can be stopped. | Current behavior conforms. | Conformant | Retain. | Policy + native Chromium. |
| C4L1-B19 | History | Bounded terminal history includes name, state, size, time, duration, transport; clear preserves focus. | Current behavior conforms. | Conformant | Retain. | Chromium reload/focus. |
| C4L1-B20 | Resume/preferences persistence | Semantic validation, sampled identity, seven-day pruning, terminal clearing, and visible storage degradation prevent false durability. | Current behavior conforms. | Conformant | Retain. | Direct/corrupt/quota tests. |
| C4L1-B21 | Browser diagnostics | Bounded structured logs, upload cursor/retry/deadline, recovery attribution, combined export, and local fallback support triage. | Current behavior conforms. | Conformant | Retain browser collector/export. | Policy/integration/Chromium. |
| C4L1-B22 | Source registry durability | Atomic primary/previous, quarantine, stable IDs, tombstones, availability, and semantic scan metadata survive restart. | Current behavior conforms. | Conformant | Retain `server.js:60-165`. | Source-root suite. |
| C4L1-B23 | Source scan/readiness | Partial/unreadable/capped scan outcomes are honest while useful results remain available. | Current behavior conforms after C3. | Conformant | Retain. | Source-root + Chromium. |
| C4L1-B24 | Catalog/search/media services | Browsing, pagination, capped search, subtitles, hashes, probes, thumbnails, and ranges are bounded and traversal-safe. | Current behavior conforms. | Conformant | Retain. | Integration. |
| C4L1-B25 | Preparation pipeline | Direct/remux/transcode planning, bounded queue/capacity, cancel, verification, persistence, and recovery match mature media senders. | Current behavior conforms. | Conformant | Retain preparation modules. | Unit/recovery/integration. |
| C4L1-B26 | Download/export streams | APK and diagnostic exports stop on abort, report terminal outcome, and handle ranges/errors. | Current behavior conforms after C3/L3. | Conformant | Retain range/concatenation helpers. | Integration. |
| C4L1-B27 | Accessibility/responsive UI | Keyboard focus, disabled/busy semantics, live regions, reduced motion, and phone width remain usable. | Current behavior conforms subject to B02 busy unification. | Conformant subject to B02 | Retain HTML/CSS semantics. | Real Chromium AX/mobile. |
| C4L1-B28 | Background/artifact boundaries | Native/system work may background; browser fallback requires the tab; existing APK may be served without building/deploying. | UI states both limitations honestly. | Accepted boundary | Retain footer and artifact-only route. | Browser/integration; no devices. |

## Completion gate

All three Material parity gaps are root-fixed and directly verified.

## Mandatory post-fix re-audit

The changed paths and their adjacent callers were re-read after implementation for races, lifecycle, recovery, focus, accessibility, and honest state.

- B01: the gate covers socket creation, a socket that opens after the offline event, close-before-open failure, normal close retry, receiver-busy retry, and active route retry. Offline now clears all related timers, changes a falsely Connected badge to Waiting, resets the active route retry budget so outage time is free, and online schedules active direct recovery before idle registration. Native/system transfers are not incorrectly restarted by the browser.
- B02: render-time locking alone did not cover implicit/programmatic form submission. The final form handler checks validation, add, and row pending state; draft input cannot re-enable controls during an add; validation generation cancellation safely permits a newer operation while its read-only stale response is ignored. Refresh remains available to show current rows, but every mutating control stays disabled and `aria-busy` until settlement.
- B03: re-audit rejected preserving an older valid offer after a malformed replacement because that paired an enabled Send button with an error. Invalid callbacks now clear route readiness and countdown, corrected callbacks recover normally, and disconnected callbacks remain ignored. IPv4, hostname, bracketed/raw IPv6, and encoded token construction all use one URL path.

No additional Material discrepancy remained. The 25 conformant/accepted feature rows preserved their established behavior.

## Final verification

- `node --check public/app.js && node --check server.js` — passed.
- Focused direct/native route and batch policy contracts — passed.
- `npm test` — passed: policy, work queue, 15 media compatibility cases, preparation/recovery, direct resume, source registry, and integration.
- `npm run test:browser` — passed in real headless Chromium/CDP with offline connection admission, online single-flight recovery, source-admin serialization, malformed/replacement native callbacks, established transfer/source/persistence/diagnostic flows, accessibility/mobile checks, and zero browser errors.
- Final structured browser diagnostics identify this tree as `browser-0.6.8`.

The preferred browser CLI was unavailable; the repository's real Chromium/CDP harness supplied equivalent navigation, interaction, accessibility inspection, screenshots, and console/exception gating.
