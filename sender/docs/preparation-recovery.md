# Preparation restart and shutdown recovery

House Courier persists preparation control-plane state in `prepared/.preparation-jobs.json`. The registry is written through a temporary file and atomic rename, independently from the prepared media and its existing per-job cache metadata.

Each record retains the stable preparation ID and key, request fingerprint, original request, input metadata, plan, progress, terminal error, and published output. Secrets are not added to the registry beyond values already required to reconstruct the local preparation request.

## Startup recovery

The preparation service restores the registry before opening its HTTP listener:

- Ready converted outputs are reconciled against their cache metadata, file size, SHA-256 digest, and a fresh compatibility probe. A valid file is republished under the same job ID.
- Ready direct-play jobs are re-resolved because they do not own a cached output file.
- Jobs interrupted while probing, queued, remuxing, transcoding, or verifying are safely re-run through resolution, probing, admission, and the bounded preparation queue under the same job ID.
- Failed and canceled jobs remain queryable so a TV that reconnects after a desktop restart still sees the terminal result.
- Stale per-job `.partial-*` files are deleted before an interrupted job is requeued. A partial conversion is never published.

If the registry is missing or malformed, the service starts with an empty in-memory registry and logs the recovery issue. Existing cache files remain available for a later idempotent submission with the same preparation key.

## Graceful shutdown

`SIGTERM` and `SIGINT` stop new preparation submissions, close connected signaling clients, and mark queued or active jobs as waiting for restart. Active FFmpeg processes receive `SIGTERM`, followed by `SIGKILL` after three seconds if necessary. The manager waits for active tasks to clean their partial files and atomically flushes the registry before the server exits.

The HTTP API and stable preparation IDs are unchanged. A TV may continue polling the same `/api/prepare/:id` URL after the desktop service returns.
