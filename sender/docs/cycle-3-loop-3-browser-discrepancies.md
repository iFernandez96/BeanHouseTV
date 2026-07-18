# Cycle 3, loop 3 — browser/desktop intended, professional, current audit

Date: 2026-07-15  
Scope: the `sender/` component, offline and loopback-only. Security-only issues, TV/Android work, devices, ADB, LAN deployment, and external services are excluded.

## Method

The latest `browser-0.6.6` tree was re-read as a user-facing product rather than compared only with its tests. Every feature was compared across: intended behavior stated in the UI/docs, behavior expected from a professional sender/library product, and exact current implementation. Each discrepancy records impact, root, resolution, and evidence.

## All-feature discrepancy matrix

| ID | Feature | Intended / professional behavior | Current root and impact | Severity | Resolution / exact refs | Verification |
|---|---|---|---|---|---|---|
| C3L3-B01 | Shared-folder response contract | Every list/add/update/rescan response is fully validated before rendering. | `validSourceRecord()` omitted nested `lastScan`; a 200 list could display invalid counts/date even though rescan responses were strict. | **High · Material** | **Resolved:** shared `validSourceScan()` is required by every source record and rescan response (`public/app.js:188-202`). | Chromium semantically malformed list response is rejected without erasing current rows. |
| C3L3-B02 | Rescan result honesty | Partial scans immediately explain skipped folders and safety truncation, not merely “complete.” | Rescan toast always said “Scan complete”; server status stayed `ready` when capped at 50,000 entries. Users could mistake incomplete inventory for complete. | **Medium · Material** | **Resolved:** `sourceScanSummary()` reports partial/skipped/capped results; server marks unreadable or truncated scans `partial` (`public/app.js:235-242,1735`; `server.js:161`). | Chromium partial-response wording; source-root/full server tests. |
| C3L3-B03 | Source mutation concurrency | An in-flight row remains visibly busy and non-actionable across background refreshes. | Busy state lived only on the old DOM node. Refresh rebuilt an enabled row, allowing duplicate or cross-row mutation races against shared focus/message state. | **High · Material** | **Resolved:** stable `sourcePendingIds` drives every render; mutations serialize across the list and settle once in `withSourceRowBusy()` (`public/app.js:64,252-293`). | Chromium delayed rescan + concurrent Refresh preserves list/row `aria-busy` and disabled actions. |
| C3L3-B04 | Direct-transfer media metadata | MKV/MOV/TS and other supported files retain truthful MIME metadata even when the OS leaves `File.type` blank. | Direct metadata defaulted every blank MIME to `video/mp4`, contradicting supported extensions and potentially selecting the wrong receiver path. | **High · Material** | **Resolved:** metadata uses extension-aware `mediaType()` with neutral octet-stream fallback (`public/app.js:1419-1430`). | Focused direct-protocol source contract plus full Chromium transfer flow. |
| C3L3-B05 | History destructive focus | Clearing history lands keyboard focus on a stable usable control even during an active transfer. | The focused Clear history button became disabled in place; the file picker can also be disabled during delivery. | **Medium · Material** | **Resolved:** Clear history makes its stable section heading programmatically focusable and focuses it after render (`public/app.js:1665-1671`). | Real Chromium focus assertion. |
| C3L3-B06 | APK download lifecycle | Download supports ranges/HEAD, stops I/O on abort, handles post-stat read errors, and logs the real terminal outcome. | Raw `createReadStream().pipe(res)` had no error handler or abort cleanup; a disappear/read error could emit unhandled error and abandoned downloads retained I/O. | **High · Material** | **Resolved:** APK uses settlement-aware `serveRangeFile()` with download headers and terminal diagnostics (`server.js:341-372,382-385`). | Syntax/full integration; shared range helper regressions. |
| C3L3-B07 | Diagnostics export lifecycle | Closing an export stops the active and queued file reads; terminal logs distinguish complete/partial/aborted. | Sequential streams continued after response close and `finish` was the only logged outcome. | **High · Material** | **Resolved:** `serveConcatenatedFiles()` owns active stream, close, continuation, byte/error counts, and one terminal result (`server.js:362-377,403`). | Integration aborts an 8 MiB export and observes `client_aborted`; server remains healthy. |
| C3L3-B08 | Selection/drop/capacity | Supported files, duplicate/capacity feedback, active lock, and outside-drop safety remain exact. | Current behavior conforms after prior loops. | Conformant | Retain `public/app.js:705-738,1580-1604`. | Policy + Chromium. |
| C3L3-B09 | Preflight/identity | Metadata, thumbnails, identity, cancellation, retry, and deadlines settle without stale mutation. | Current behavior conforms after C3/L2. | Conformant | Retain `public/app.js:301-316,650-704`. | Chromium hung/revoked file flows. |
| C3L3-B10 | Queue management | Reorder/retry/skip/remove preserve stable identity, scroll, focus, and actionable state. | Current behavior conforms. | Conformant | Retain `public/app.js:584-641,1613-1640`. | Chromium queue interaction suite. |
| C3L3-B11 | Connection controls | Connect/stop/disconnect/reconnect accurately represent intent and invalidate route-owned offers. | Current behavior conforms. | Conformant | Retain `public/app.js:452-489,998-1061,1538-1567`. | Real/fake WebSocket Chromium flows. |
| C3L3-B12 | WebSocket isolation | Replaced sockets and stale messages cannot mutate the current route. | Current behavior conforms after C3/L2. | Conformant | Retain `public/app.js:1015-1018`. | Focused contract + Chromium. |
| C3L3-B13 | WebRTC negotiation | Candidate ordering, generation checks, busy recovery, and route replacement are bounded. | Current behavior conforms. | Conformant | Retain `public/app.js:1157-1323`. | Policy/direct/integration. |
| C3L3-B14 | Attempt correlation | Duplicate/late terminal and regressing progress messages cannot affect replacement work. | Current behavior conforms. | Conformant | Retain `public/app.js:1113-1155`. | Policy + Chromium terminal races. |
| C3L3-B15 | Native transfer controls | Progress inactivity, pause/resume, cancel, retry, and control timeouts remain actionable. | Current behavior conforms. | Conformant | Retain `public/app.js:1113-1155,1448-1536`. | Chromium native flow. |
| C3L3-B16 | Browser-direct streaming | Resume/checkpoint/hash/backpressure/recovery are bounded and truthful. | Current behavior conforms except MIME root B04. | Conformant subject to B04 | Retain `public/app.js:1324-1430`. | Direct contracts + Chromium. |
| C3L3-B17 | Batch auto-advance | Ready work starts after an optional cancelable countdown only on a visible intended route. | Current behavior conforms after C3/L2. | Conformant | Retain `public/app.js:756-783,893-906`. | Policy + Chromium late-offer flow. |
| C3L3-B18 | Browser lifecycle/unload | Hidden idle routes suspend; foreground recovery and retained-work unload warnings are honest. | Current behavior conforms. | Conformant | Retain `public/app.js:1563-1583`; `batch-policy.js:72-76`. | Policy + Chromium. |
| C3L3-B19 | Resume persistence | Content identity, seven-day pruning, semantic validation, and terminal clearing avoid false resume. | Current behavior conforms. | Conformant | Retain `public/app.js:128-130,301-316,319-342`. | Direct contract + corrupt-storage Chromium. |
| C3L3-B20 | History/preferences | Bounded history and preferences survive or visibly report local persistence degradation. | Current behavior conforms except focus root B05. | Conformant subject to B05 | Retain `public/app.js:505-549`. | Chromium reload/quota/focus. |
| C3L3-B21 | Browser diagnostics | Structured bounded events, retry cursor, collector deadlines, export fallback, and health attribution remain truthful. | Current behavior conforms; server export lifecycle isolated in B07. | Conformant subject to B07 | Retain `public/app.js:347-421,1655-1681`. | Policy/integration/Chromium. |
| C3L3-B22 | Source add/validate/edit | Draft preservation, request deadlines, stale-generation rejection, focus, and runtime availability remain professional. | Current behavior conforms except B01-B03. | Conformant subject to B01-B03 | Retain `public/app.js:263-293,1692-1742`. | Chromium source suite. |
| C3L3-B23 | Registry durability | Atomic primary/previous writes, quarantine, stable IDs, tombstones, and semantic recovery remain deterministic. | Current behavior conforms. | Conformant | Retain `server.js:60-146`. | Source-root restart/corruption suite. |
| C3L3-B24 | Catalog/search/subtitles | Traversal boundaries, pagination/search caps, adjacent subtitles, hashes/probes/thumbnails, and ranges remain bounded. | Current behavior conforms. | Conformant | Retain `server.js:181-329,457-550`. | Full integration. |
| C3L3-B25 | Media preparation | Deduplication, overload, cancel, persistence, recovery, verification, and cleanup remain bounded. | Current behavior conforms. | Conformant | Retain `media-prepare.js`, `work-queue.js`. | Unit/recovery/integration. |
| C3L3-B26 | Accessibility/responsive UI | Status/live regions, semantic progress, focus continuity, reduced motion, and mobile width remain usable. | Current behavior conforms except B05. | Conformant subject to B05 | Retain HTML/CSS semantics. | Real Chromium AX/mobile/zero-error gate. |
| C3L3-B27 | Server diagnostics/shutdown | Request correlation, terminal outcomes, redaction, rotation, and graceful shutdown remain reliable. | Current behavior conforms except export stream root B07. | Conformant subject to B07 | Retain server logger/shutdown. | Integration/process suite. |
| C3L3-B28 | Artifact boundary | Browser server serves an existing APK without building/deploying or touching devices. | Boundary remains correct; stream quality root B06. | Accepted boundary subject to B06 | Serve only existing artifact. | Offline server tests; no Android/device action. |

## Completion gate

All seven Material discrepancies are root-fixed and directly verified.

## Mandatory post-fix re-audit

The final tree was re-read after implementation, including every changed function's callers, concurrent state, cancellation/abort behavior, error settlement, persistence, focus, and schema boundaries.

- B01/B02: list and rescan now share the same semantic scan validator. Re-audit tightened the invariant so `ready` cannot coexist with skipped folders or truncation; server registry recovery enforces the same rule. Partial UI copy covers both conditions.
- B03: re-render persistence alone was insufficient because different rows shared one focus/message channel. The final implementation serializes all row mutations, disables every row action while pending, preserves list/row busy semantics through Refresh, and settles state once.
- B04: inferred MIME is computed from the active queue item at metadata-send time. Supported empty-`File.type` MKV/MOV/WebM/TS paths are truthful; unknown extensions use `application/octet-stream`, never a false MP4 claim.
- B05: re-audit caught that the file picker may be disabled during an active delivery. The final focus target is the stable History heading, independent of transfer state; queue Clear still returns to the picker because it cannot run while active.
- B06: APK HEAD/GET/ranges share the settlement-aware range helper. Missing files, invalid ranges, stream error, finish, and client abort each settle once; download headers and no-store policy remain intact.
- B07: diagnostics continuation checks settlement before opening another file. Client close destroys the active stream, prevents queued reads, and logs 499/client_aborted; individual read failures continue available logs but yield a truthful partial outcome.

No additional Material discrepancy remained. The 21 conformant/accepted rows retained their intended behavior after these changes.

## Final verification

- `node --check public/app.js && node --check server.js` — passed.
- Focused direct-protocol, source-root, and integration suites — passed, including MIME inference, semantic scan recovery, partial rescans, zero-byte ranges, and aborted diagnostics export.
- `npm test` — passed: policy, work queue, 15 media cases, preparation/recovery, direct contracts, source registry, and integration.
- `npm run test:browser` — passed in real headless Chromium/CDP: source schema/races/busy refresh, partial result messaging, transfers, history focus, persistence, diagnostics, accessibility, responsive layout, and zero browser errors.
- Final structured browser diagnostics identify this tree as `browser-0.6.7`.

The preferred browser CLI was unavailable; the repository's real Chromium/CDP harness provided equivalent navigation, DOM interaction, accessibility inspection, screenshots, and console/exception gating.
