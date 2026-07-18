# Canonical 0.7.0 phone catalog route fix

## Root cause and local proof

The failed canonical phone advertised an overlay-network address even though its signaling socket reached the sender over the local network. The TV copied the advertised URL and issued a direct, unauthenticated catalog GET. Both TV attempts expired after about 12 seconds, and neither had a matching phone `catalog_started` event. Direct local requests to the same phone service succeeded, proving the provider/catalog implementation was healthy and placing the failure before phone HTTP acceptance. Raw addresses from that incident are intentionally omitted.

`tools/reproduce-tv-phone-catalog.js` reproduces the complete local path without using any device or active runtime:

1. Start an isolated sender on a random loopback port.
2. Register mock phone and TV peers through the real room-code WebSocket protocol.
3. Relay a phone source advertising an unreachable peer address.
4. Reproduce the captured direct GET exactly: `offset=0&limit=60&media=all&sort=modified&order=desc`, with no catalog token, cookie, or authorization header.
5. Confirm the old route fails, the sender reconciles the source to its observed peer, and the corrected request succeeds.
6. Confirm route-decision telemetry contains only route classes and outcomes, never raw addresses, URLs, document IDs, or credentials.

The canonical defense has three layers:

- Android advertises the IPv4 selected by its live signaling socket, falling back only to a transport-validated private Wi-Fi/Ethernet address and otherwise failing closed.
- The sender validates the exact `http://IPv4:8790/source/catalog` shape and reconciles its host to the authenticated signaling peer before storage or TV fan-out.
- The TV treats the reconciled catalog origin as authoritative for media, original, display, thumbnail, probe, hash, and subtitle URLs; superseded catalog requests are aborted.

## Fail-closed physical verification plan

Do not begin until TV access is explicitly authorized. Phone/sender changes require explicit authorization as well.

### Preflight

- Re-hash the APK, WGT, and sender source archive and compare them with the signed build report.
- Verify readable, immutable rollback artifacts and exact restoration commands for TV 0.6.3, phone 0.6.4, and sender `98018593`.
- Record the current installed/runtime identities without changing them. Keep BeanHouse foregrounded and the phone unlocked for source checks.
- Start one correlated evidence capture covering sender diagnostics, phone diagnostics upload, and TV diagnostics. Record the wall-clock start and the candidate hashes.
- Stop immediately if any rollback artifact, signature, hash, runtime identity, or logging path is missing.

### Staged activation

1. Activate only the canonical sender and verify health, source-token authentication, WebSocket registration, and controller routing. Roll back before continuing on any failure.
2. Install the canonical APK only if authorized. Verify app identity, foreground service/listener health, shared-folder state, Camera availability, and `advertisement_route_published`. The selected class must be `private_lan`; an overlay-only route must be unavailable.
3. Install the canonical WGT only after the first two stages pass. Verify its package hash and launch identity before browsing Sources.

### Catalog acceptance

- Open the phone source at root and capture the TV catalog request ID.
- Require sender `phone_catalog_route_evaluated` outcome `validated` or `reconciled`, with an observed private-LAN class.
- Require matching TV `catalog_dispatched`, `catalog_headers_received`, `catalog_body_received`, `catalog_body_parsed`, and `catalog_loaded` phases. Require matching phone `request_classified`, `catalog_started`, and `catalog_served` phases for the correlated request.
- Record cold and warm root timings. Target: cold headers under 3 seconds and completion under 5 seconds; warm completion under 1 second. Any 12-second timeout, HTTP status 0, missing phone acceptance, CGNAT TV target, or malformed catalog is a failure.
- Navigate away during a deliberately cold request. Require TV `catalog_canceled` and phone client-disconnect/cleanup evidence, with no late UI overwrite.
- Exercise root/folder pagination, search, Images/Videos/All filters, every sort direction, Play all, Shuffle, and Next against a large catalog.

### Regression acceptance

- Verify video and image thumbnails, instant 1080 preview, seamless no-black 4K handoff, cold/warm UHD cache timing, previous/next sliding-window navigation, and navigation cancellation.
- Verify video open/seek/Back, photo-to-video and video-to-photo transitions, D-pad and phone-controller latency, focus retention, and all source controls.
- Verify Range requests return 206 with correct `Content-Range`, AVPlay starts and cleans up, photo jobs/caches cancel or release on Back, and memory/jank telemetry returns to baseline after leaving viewers.
- Export correlated diagnostics and confirm route/timing/cleanup evidence is present without tokens, raw paths, filenames, or raw addresses.

### Failure and rollback

- On the first real acceptance failure, stop testing and capture the correlated request window plus current identities and hashes.
- Roll back every changed component in reverse order. Do not attempt an unreviewed hot fix on a device.
- Verify TV 0.6.3, phone 0.6.4, and sender `98018593` identities and original behavior are restored, then retain the failed candidate logs with the candidate hashes and failed checklist item.
