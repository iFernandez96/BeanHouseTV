# Cycle 6, loop 3 — final browser/desktop discrepancy audit

Date: 2026-07-15  
Scope: the `sender/` component only. The audit and verification were offline/loopback-only; no TV, phone, ADB, LAN deployment, or external service was used.

## Method and acceptance standard

Each feature was traced as **intended behavior → professional implementation pattern → exact implementation discrepancy/root cause → evidence**. A feature was conformant only when invalid input, cancellation, replacement/stale callbacks, deadlines, persistence degradation, lifecycle transitions, focus/accessibility, and resource settlement were either exercised or bounded by an adjacent lower-level contract. Logging received an independent frontend/Node re-audit covering canonical and legacy schema compatibility, request/correlation continuity, sanitization, duplicate/rate bounds, fatal/unhandled capture, upload/export failure behavior, and telemetry feedback loops.

Material discrepancies were fixed at their ownership boundary, given focused regression evidence, and then re-audited across adjacent paths. Security-only work was excluded; the redaction work below is part of the explicitly required diagnostic-data contract. This final pass independently reopened every row against implementation and tests rather than accepting the earlier C6/L3 conclusions. The final audited identity is `browser-0.6.19`.

The preferred `agent-browser` CLI was unavailable. The repository's real headless Chromium/CDP harness provided equivalent navigation, input, dialogs, failure injection, accessibility-tree inspection, responsive screenshots, console/exception collection, and bounded child-process teardown.

## Material findings resolved in this loop

| Finding | Exact discrepancy and root cause | Impact | Resolution and focused evidence |
|---|---|---|---|
| C6L3-R01 — canonical/legacy ownership | The server compatibility object spread canonical fields first and sanitized legacy details last. A detail named `event`, `severity`, `route`, or another canonical key could overwrite the authoritative envelope. Root cause: compatibility flattening had no explicit precedence contract. | **Medium:** parsers could receive internally contradictory events and misroute incident triage. | Sanitized details now precede the canonical envelope; canonical fields and explicit aliases win. Integration verifies canonical server fields while legacy fields remain available. |
| C6L3-R02 — incomplete cross-boundary correlation | Browser source events always used the page route `/`; export generated its request ID after `export_requested`; server canonical correlation ignored already-pseudonymized `transferRef`/`roomRef`. Root cause: correlation was added independently at transport and compatibility layers. | **Medium:** related browser/server/API/transfer events could not always be joined without inference. | API routes now flow into the canonical browser route; source and export event families share request IDs; diagnostic upload attempts carry the exact header ID; raw IDs and pre-sanitized refs converge on one canonical correlation without double hashing. Structured, integration, and Chromium assertions cover each path. |
| C6L3-R03 — sanitization gaps in compatibility context | Browser `message` was appended after the shared sanitizer; server collector device/session/batch aliases were appended raw; camel-case refresh tokens, backup/quarantine paths, device/source labels, and video filenames were not consistently classified. Root cause: context added after envelope creation bypassed key-aware sanitization, while the original key patterns covered only the first known spellings. | **Medium:** exported diagnostics could retain data forbidden by the logging contract even though the canonical `details` object was clean. | Compatibility message/collector fields now pass through the shared sanitizer; credential/path patterns cover legacy/camel spellings; identifiers are pseudonymized; device/source labels and filenames are redacted while file extensions remain. Focused tests assert absence and bounded utility. |
| C6L3-R04 — telemetry feedback loop | The first upload-attempt instrumentation recorded `upload_started` before checking whether the upload cursor was already at the tail. Once caught up, every 15-second poll would create the only pending event and upload itself forever. Root cause: observability mutation preceded the scheduler's no-work guard. | **Medium:** permanent idle network/disk/log noise and misleading collector activity. | `hasPendingDiagnostics()` now proves pre-existing work before an attempt is recorded. The in-batch attempt event remains correlated, but a caught-up cursor cannot start work. Batch-policy and Chromium finite-volume checks cover the feedback boundary. |
| C6L3-R05 — collector event-shape integrity | The diagnostics collector bounded and sanitized a batch but treated every first-2,000 value as accepted. `null`, arrays, and objects without an event discriminator became noncanonical NDJSON; a top-level array was acknowledged as an empty valid batch. Root cause: validation existed at JSON/batch-size boundaries, not at the batch/envelope ownership boundary. Trigger: corrupt or mixed-validity collector input. | **Medium:** malformed records polluted exports and accepted counts, obscuring valid evidence during the incidents diagnostics are meant to explain. | The collector now requires an object with an events array, salvages only event-bearing object siblings, and records submitted/accepted/rejected counts. Integration proves valid-sibling preservation, malformed-sibling exclusion, and explicit top-level-shape rejection. |
| C6L3-R06 — collector durability acknowledgment | `appendDiagnosticLine()` swallowed rotation/append failures and `/api/logs` still returned 204. Root cause: filesystem persistence had no commit result at the HTTP acknowledgment boundary. Trigger: unavailable diagnostics path, filesystem error, or failed rotation while uploading browser evidence. | **High:** the browser advanced its cursor and discarded the only retryable copy even though nothing reached server storage. | Accepted sanitized siblings are appended as one commit-aware block. Failure returns 507 before cursor acknowledgment; the browser's existing non-OK retry path retains the batch. Integration replaces the diagnostics file with an unwritable directory and requires 507. |
| C6L3-R07 — pre-description ICE pressure | `pendingRemoteCandidates` appended every current-route candidate received before the remote description. Generation cleanup was correct, but there was no capacity bound. Trigger: a buggy peer emits an excessive candidate stream before its answer settles. | **Medium:** one route negotiation could grow browser memory indefinitely and weaken page responsiveness. | `BatchPolicy.bufferRemoteCandidate()` preserves order up to 128 entries, rejects further candidates with structured pressure evidence, and existing route close/replacement still clears the owned list. Policy and direct-contract regressions pin the cap and app usage. |

## Every-feature final matrix

| ID | Feature and intended behavior | Professional pattern | Exact discrepancy/root cause at final audit | Evidence / disposition |
|---|---|---|---|---|
| C6L3-B01 | Startup restores only valid local state and renders a usable initial screen. | Schema validation, sibling salvage, bounded canonical rewrite, explicit degraded-state notice. | None remains; malformed history/checkpoint/diagnostic children are isolated instead of invalidating unrelated state. | Storage contracts plus reload/corruption Chromium fixtures. |
| C6L3-B02 | Connect/stop intent behaves once across rapid clicks, offline, background, and foreground. | One intent owner, idempotent stop, generation-bound async work. | None observed. | Fake/loopback socket and visibility/online Chromium paths. |
| C6L3-B03 | WebSocket open/registration/close/retry cannot be mutated by an obsolete socket. | Replacement identity, open deadline, bounded exponential retry, stale callback rejection. | None observed. | Direct contracts, integration routing, and Chromium close-before-open/timeout paths. |
| C6L3-B04 | TV/peer replacement immediately invalidates old readiness and routes. | Connection/route generation ownership and target identity checks. | None observed. | Replacement receiver and stale-route Chromium cases. |
| C6L3-B05 | File selection/drop admits only supported, non-empty, nonduplicate work within capacity. | Local aggregate validation before mutation; global drop navigation guard. | None observed. | Policy and real file-input/drop Chromium cases. |
| C6L3-B06 | File identity reads are deterministic, cancelable, and bounded. | Sampled fingerprint deadline, weak-map dedupe, generation/replacement cancellation. | None observed. | Direct resume contract and revoked/hung-file Chromium cases. |
| C6L3-B07 | Media preflight is advisory, bounded, and cannot publish stale results. | Fixed worker queue, per-row token, timeout/error terminal states. | None observed. | Work-queue unit tests and Chromium metadata/decode/error saturation. |
| C6L3-B08 | Preview/thumbnail resources settle on success, error, timeout, or removal. | Owned object URLs/media reset/canvas cleanup/timers. | None observed. | Chromium cleanup assertions and zero-exception gate. |
| C6L3-B09 | Queue reorder/remove/clear/retry/skip preserves exact row identity and focus. | Stable IDs, active-row locking, delegated actions, deterministic focus/scroll restoration. | None observed. | Batch policy plus keyed-row Chromium interactions. |
| C6L3-B10 | Closing a page warns only when active or retained unfinished work would be lost. | State-derived `beforeunload`, no warning for settled/empty state. | None observed. | Batch-policy and browser unload assertions. |
| C6L3-B11 | Native offer/handoff rejects malformed, disconnected, or stale host/token callbacks. | Route validation and generation ownership before state mutation. | None observed. | Direct-transfer contracts and malformed/replacement Chromium paths. |
| C6L3-B12 | WebRTC signaling applies only to the current peer/route and buffers candidates safely. | Peer identity, route generation, remote-description gate, bounded candidate buffer and disconnect recovery. | R07 resolved the previously unbounded pre-description buffer. | Policy/direct/browser stale candidate/answer/disconnect and capacity cases. |
| C6L3-B13 | Signaling messages reject invalid JSON and invalid nested shapes without corrupting room state. | Validate discriminator and nested data before routing; structured terminal rejection evidence. | None observed. | Integration invalid JSON/shape/signal-shape cases. |
| C6L3-B14 | Transfer status is correlated, monotonic, and terminal exactly once. | Attempt ID/generation, explicit allowed-state table, monotonic received bytes, one-shot terminal take. | None observed. | Policy and Chromium mismatch/regression/duplicate/late terminal cases. |
| C6L3-B15 | Pause/resume/cancel exposes pending state, acknowledges success, and times out retryably. | Single pending control, disabled duplicate action, deadline, generation invalidation. | None observed. | Native control and direct route Chromium coverage. |
| C6L3-B16 | Browser direct streaming handles read/send failure, backpressure, pause, cancellation, and reconnection. | Owned stream generation, negotiated chunks, backpressure deadline, persisted checkpoint. | None observed. | Direct contract and full Chromium transfer flow. |
| C6L3-B17 | Receiver capacity/checkpoint/hash/final receipt remains authoritative. | Sender never claims completion before receiver receipt; resume from receiver checkpoint. | No sender-side discrepancy; receiver behavior remains an accepted component boundary. | Protocol/integration and terminal-state assertions. |
| C6L3-B18 | Progress/rate/ETA is finite, monotonic, and becomes actionable on inactivity. | Clamping, milestone logging, timeout-to-stalled/retry state. | None observed. | Policy and native/direct Chromium inactivity/progress paths. |
| C6L3-B19 | Batch auto-advance starts only the still-valid next item and can be stopped. | Fire-time identity/route/readiness revalidation, visibility suspension, explicit countdown cancellation. | None observed. | Policy and Chromium queue-mutation/hidden/stopped countdown cases. |
| C6L3-B20 | Terminal history persists at most once, recovers after write failure, and stays bounded. | Terminal ownership, rollback/session retention, canonical newest-50 storage. | None observed. | Chromium completion-time quota failure, retry, reload, and overflow fixtures. |
| C6L3-B21 | History clear/rename/remove confirmation settles exactly once and restores focus. | One dialog request owner; prevent native method-dialog submit; validate before owned close; rollback failed commit. | None remains from C6/L2. | Invalid required rename, Cancel/Escape/Enter/mouse, exact return value, failed-clear retry Chromium assertions. |
| C6L3-B22 | Preferences and storage degradation never silently destroy unread data. | Validated reads, attributed per-feature write failure, safe default, later recovery. | None observed. | Storage VM contract and quota/recovery Chromium paths. |
| C6L3-B23 | Resume checkpoints reject malformed/orphaned/expired/excess state and migrate identity safely. | Key/value identity validation, TTL, newest-100 cap, terminal cleanup. | None observed. | Direct resume/storage contract and reload fixtures. |
| C6L3-B24 | Source API input/response failure preserves current data and a newer draft. | Request ID/deadline, body deadline, response schema, mutation generation, draft ownership. | None observed after R02 route/correlation fix. | Invalid JSON/schema, hung body/header, stale validation Chromium cases. |
| C6L3-B25 | Source add/rename/rescan/remove serializes mutations and retains busy ownership across rerender. | One mutation owner, row ID lock set, exact focus request, terminal cleanup. | None observed. | Delayed overlap, failure, partial/unavailable and refresh Chromium paths. |
| C6L3-B26 | Source registry survives corrupt primary/backup, restart, env override, tombstones, and unavailable roots. | Atomic durable write/fsync, backup recovery/quarantine, stable IDs, no tombstone revival. | None observed. | Source-root suite. |
| C6L3-B27 | Catalog browsing, subtitles, and byte ranges isolate bad entries and close resources. | Root confinement, caps/pagination, exact sidecar association, range semantics, abort-aware streams. | None observed. | Integration catalog/subtitle/range/client-abort coverage. |
| C6L3-B28 | Probe/hash/thumbnail/preparation work is bounded, deduplicated, cancelable, and restart-safe. | Work queue, generation/cache ownership, child cancellation, verified atomic output, recovery registry. | None observed. | Work, media, preparation, recovery, and integration overload suites. |
| C6L3-B29 | APK/static/download delivery is bounded and supports correct range/abort outcomes. | Constrained static root, range response, stream finish/close settlement, structured request terminal event, artifact provenance before mirroring. | Runtime route is conformant: `/BeamSender.apk` deliberately serves the current Android build path. The optional `public/BeamSender.apk` mirror is stale and was intentionally not staged during a still-moving Android build; see the artifact handoff below. | Integration download/range/abort and diagnostics-export stream evidence; exact source/mirror hashes recorded below. |
| C6L3-B30 | Accessibility and responsive behavior preserve perceivable status, keyboard focus, and nonoverflowing layout. | Native semantics, live-region discipline, busy/disabled truth, reduced motion, focus return. | None observed. | Chromium AX tree, keyboard/dialog, 390px overflow, and screenshots. |
| C6L3-B31 | Canonical frontend/Node schema is stable while legacy readers remain compatible. | One shared UMD module; canonical precedence; explicit aliases. | R01 resolved. | Structured unit plus canonical integration/Chromium assertions. |
| C6L3-B32 | HTTP and transfer operations are joinable across browser/server boundaries. | Header request IDs plus deterministic pseudonymous correlation, unchanged for already-safe refs. | R02 resolved. | Source/upload/export Chromium IDs and media/transfer integration correlations. |
| C6L3-B33 | Diagnostic content excludes credentials, sensitive labels, raw IDs, paths, and filenames while retaining bounded utility. | Key/text/URL/error sanitization before every persisted canonical or compatibility field. | R03 resolved. | Expanded structured tests, collector integration absence checks, Chromium error/file checks. |
| C6L3-B34 | Logging cannot grow or flood independently of product activity. | Exact short dedup, per-event rate windows, capped maps/buffers/files, observable suppression, no telemetry feedback. | R04 resolved; no duplicate/noisy event family remains. | Suppression counters/bounds, `hasPendingDiagnostics`, finite Chromium upload starts, 1,000-event browser cap, rotated server file. |
| C6L3-B35 | Browser errors/rejections and Node fatal failures are captured without changing runtime semantics. | Shared normalized callback; browser passive listeners; Node `uncaughtExceptionMonitor` origin; no fatal handler. | None remains; earlier handler-based suppression was already removed in the authoritative baseline. | Synthetic browser error/rejection plus child-process nonzero exit for exception and rejection. |
| C6L3-B36 | Diagnostic upload/export is single-flight, correlated, bounded, recoverable, durably acknowledged, and locally exportable. | Pre-existing-work guard, batch cursor, commit-aware collector, request deadline, coalesced urgent retry, body deadline, local fallback. | R02/R04/R06 resolved. | Batch policy, integration collector/write-failure, and Chromium timeout/recovery/header/fallback paths. |
| C6L3-B37 | Offline/online, visibility, unload, shutdown, sockets, streams, timers, and test children settle cleanly. | Explicit lifecycle ownership, generation invalidation, bounded shutdown/force path, cleanup finally blocks. | None observed. | Browser/integration lifecycle and bounded harness teardown; final zero console/exception gate. |
| C6L3-B38 | Collector intake preserves canonical diagnostic integrity under corrupt/mixed input. | Validate batch shape, salvage valid siblings, bound intake, expose rejection counts, and never persist noncanonical children. | R05 resolved. | Integration mixed/top-level shape cases plus exported NDJSON inspection. |

## Mandatory post-fix re-audit

### Schema and compatibility

- Canonical fields are created once by `envelope()`. Server flattening now writes sanitized legacy details first, then canonical fields, then `time`/`level`/`requestId` aliases. A detail cannot replace `timestamp`, `severity`, `component`, `route`, `operation`, `event`, `request_id`, `correlation_id`, `details`, or `error`.
- Browser compatibility fields are either generated identifiers/state or sanitized before assignment. The formerly raw `message` path now uses the same text sanitizer.
- Collected browser events are recursively sanitized before persistence; collector device/session/batch aliases are separately pseudonymized after the spread.

### Correlation and routes

- Source start and terminal events use the same `request_id`, record the query-free `/api/source-roots...` route, and compare the echoed response ID.
- Export request, fallback, and success events use the same ID sent in `X-Beam-Request-ID`; the server request event records it.
- Upload `upload_started` is added to the batch after pre-existing work is proven and uses the exact header ID. No success event is generated after advancing the cursor, avoiding a terminal-event feedback chain.
- Raw transfer/connection/preparation IDs are pseudonymized once. Existing `transferRef`/`roomRef` values enter via `correlation_ref`, producing the same canonical and legacy join key rather than a double hash.

### Sanitization and bounds

- Canonical details, errors/stacks, legacy message, flattened server aliases, and collector metadata were each traced to the shared sanitizer before persistence.
- Credential keys/text cover authorization, cookies, token variants, passwords, secrets, credentials, and API keys. URL query/fragment/user info is removed. Paths, backup/quarantine locations, user/device/source labels, stable diagnostic IDs, and filenames have explicit handling.
- Recursive depth/key/array/string/cycle bounds still apply. Redaction occurs before stable-signature generation, so secret variation cannot defeat dedup and leak through suppression metadata.
- Dedup and rate maps remain capped; counters prove both suppression modes. Browser buffer, upload batch, accepted collector batch, and server rotation remain independently bounded.

### Unhandled and diagnostic lifecycle

- Browser listeners record errors/rejections without cancellation. Node uses only the monitor event, records the supplied exception/rejection origin, and preserves nonzero fatal exit in isolated child tests.
- The caught-up diagnostic cursor is tested as `hasPendingDiagnostics() === false`; instrumentation is below that guard. Failed attempts retain their in-batch evidence for retry; successful attempts advance through that event. A 100-event boundary may require one later batch but terminates when caught up.
- Upload remains single-flight; urgent flush requests coalesce; timeout/body/export failure restores controls and preserves local fallback. Offline behavior leaves durable pending data and resumes on a later online signal.
- Collector input shape is checked independently of JSON syntax. Mixed batches preserve valid event siblings and drop malformed ones with explicit counts; an invalid top-level batch is rejected instead of masquerading as an empty success.
- Collector acknowledgment now follows a successful block append. A 507 leaves the browser cursor unchanged, so retry remains at-least-once; partial per-event acknowledgment cannot split a batch.

### Signaling pressure and settlement

- Candidate identity and route-generation gates are unchanged. Before the remote description, only the first 128 current-route candidates are retained in order; excess candidates are ignored with bounded structured evidence.
- Successful remote-description settlement flushes the owned entries. Peer replacement, local route close, and recovery clear the list, so the cap introduces no cross-generation retention.
- Direct-channel/signaling outer and nested message-shape guards remain ahead of discriminator access. The new capacity policy does not weaken malformed-message rejection or candidate application checks.

### Adjacent product behavior

The shared logging changes do not participate in product state transitions. Suppressed log calls are ignored by product code; the only consumer of a returned event ID is the disabled-while-running export action, which cannot produce an exact concurrent duplicate. Collector 507 enters the already-tested non-OK upload retry path without changing product state. Re-audit of connection, transfer, queue, history, source, dialogs, workers, accessibility, and lifecycle found no new timer, focus, storage, or state owner introduced by logging. The ICE cap changes only pre-description queue admission; normal ordered application, focus, transfer, and retry ownership remain unchanged.

## Verification gate

The final stable-tree results and artifact hashes are recorded after the last edit below. Required gate:

- Syntax: `public/structured-log.js`, `public/batch-policy.js`, `public/app.js`, `server.js`, integration and Chromium harness.
- Focused: structured logging, batch policy, integration, fresh real Chromium.
- Full: `npm test` followed sequentially by a new `npm run test:browser` process.
- Browser completion requires zero unexpected console errors/runtime exceptions and bounded child cleanup.

Final authoritative result:

- Syntax checks passed for `public/structured-log.js`, `public/batch-policy.js`, `public/app.js`, `server.js`, all directly changed focused tests, integration, and the Chromium harness.
- `npm test` passed sequentially on the final tree: structured logging, batch policy/ICE capacity, bounded work queue, 15 Samsung compatibility cases, media preparation/recovery, direct resume/storage, source registry, and integration including collector shape salvage and 507 durability acknowledgment.
- Only after that suite exited successfully, a new `npm run test:browser` process passed shared-folder management, dialogs, queue/batch controls, preflight, native/direct transfer, history/persistence, logging correlation/redaction/noise, upload/export recovery, accessibility, mobile layout, and the harness's unexpected-console/runtime-exception gate.
- Post-gate hashes match the pre-gate snapshot for every source and test file below. No browser/desktop implementation or test moved during the sequential gate.

Authoritative browser/desktop provenance:

| File | Modified (America/New_York) | SHA-256 |
|---|---|---|
| `public/structured-log.js` | 2026-07-15 12:15:36 | `4b20712380a599fb58d29ccc1d3383f6861fb855e5477be002d8d8c86b856e20` |
| `public/batch-policy.js` | 2026-07-15 12:32:00 | `1709a26e0cc9ec8f8d75057f553b550e9bdc2de3d7b9370a73e7d5a77ab0320b` |
| `public/app.js` (`browser-0.6.19`) | 2026-07-15 12:32:00 | `a6d9b167c1a65b8743b4c6dce390b03cad0a56e6e57f1094da9691d044762e93` |
| `server.js` | 2026-07-15 12:30:39 | `3cd9980b501fe23c9063f7ae7add2a5d7af8898e456b18454b5887c7b319fa59` |
| `public/index.html` | 2026-07-15 11:56:41 | `a19ba46c633415b03e752a0e08c449aec2be987454f0eec97d6e812fb4e374f5` |
| `test/structured-log.test.js` | 2026-07-15 12:17:08 | `aca3bda1bfa901555102576ac90e36bc493f6ba3792abe127820c949b58cc9ac` |
| `test/batch-policy.test.js` | 2026-07-15 12:32:00 | `a853ce526f9a3b7f4548ccc90d0301904385a6082dff8af7d67cfb535589b3a4` |
| `test/direct-resume-contract.js` | 2026-07-15 12:32:00 | `44ff24f44231b5772212ead23d4cb2e36a55fbb8d1491cbd8008234ac0c29ee9` |
| `test/integration.js` | 2026-07-15 12:30:39 | `cd00aef3d7a6439d13b4b07fe71787b556cbd4e626d54b8c7f7396f1db500cb0` |
| `test/browser-ui.js` | 2026-07-15 12:18:08 | `3ede289dfc254811d601b83412d43b72ee9ddaf4c614f33a1f232ee0db5778c4` |
| `package.json` | 2026-07-15 12:00:08 | `963664c346136b66ffec98c6d8a014798cda426e0c7ca76de23513fb72b19e9c` |
| `docs/structured-logging.md` | 2026-07-15 12:32:29 | `0587e56a9e19585b5a20e0d7d2e0edc219b8be275266326d361c7e8c3d3212b1` |

## Accepted platform boundaries

- Browser-direct transfer requires the sender page to remain open; background/visibility handling is bounded, but this browser cannot promise OS-level continuation after page or process termination.
- Receiver capacity, resume checkpoint, final hash/placement, library publication, and playback remain receiver-authoritative. The sender exposes and verifies the protocol boundary without claiming receiver-only outcomes.
- Physical TV/phone behavior, ADB/SDB integration, LAN transport, deployment, and external services were not exercised. Their absence is a declared scope boundary, not evidence of end-device conformance.

## Android APK mirror handoff — intentionally not published

Private signed APKs, legacy browser-tree mirrors, machine paths, and their
handoff hashes are excluded from the public source tree. The `/BeamSender.apk`
route resolves `BEANHOUSE_APK_PATH` when explicitly configured, otherwise it
uses the monorepo-local `android/build/BeanHouseSender.apk`. Release operators
must verify that local artifact independently before enabling the route.
3. Copy to a temporary file in `public/`, preserve normal artifact permissions, sync/close it, and atomically rename it over `public/BeamSender.apk`; do not overwrite in place.
4. Require byte-for-byte comparison and equal SHA-256/size between source and mirror.
5. Re-run the APK download/range integration check and update the final cross-project artifact manifest with both matching paths and digest. If the source hash changes at any point, discard the temporary mirror and restart from step 1.

This report changes when final provenance is written, so its own hash is deliberately not self-referential. No device, ADB, LAN, deployment, or external-network action was used.
