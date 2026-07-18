# Public release 0.7.0

Status: sanitized public candidate; local verification required before device authorization.

Included capabilities:

- UHD photo preparation, range streaming, cache reuse/invalidation, cancellation, no-black preview handoff, and sliding-window warming.
- Video preparation, AVPlay lifecycle and fallback behavior, photo/video/Back transitions, and cleanup telemetry.
- Phone catalog route reconciliation, authenticated source APIs, thumbnails, filtering, sorting, pagination, and navigation cancellation.
- Same-clock phone-to-sender route/terminal-ack telemetry and TV focus-dispatch telemetry.
- Controller, Play all, Shuffle, Next, D-pad, spatial focus, and large-library behavior.

The public manifest records only source/version provenance and hashes of locally reproducible public candidates. It contains no rollback path, device target, signing identity, runtime credential, or private artifact.

Signed APK and WGT hashes are reproducible within the same owner-held signing environment. Cross-machine reproducibility is established independently through the exact sanitized source commit, deterministic sender source/runtime archives, and deterministic unsigned TV payload metadata; private signing identities are neither embedded nor published.

Intentionally excluded: APK/WGT binaries, signing keys and certificates, rollback/runtime bundles, private source histories and tags, device backups, logs, diagnostics, screenshots, generated storyboards, media, and machine-local configuration.
