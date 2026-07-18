# Media preparation API

The sender service can inspect a desktop-library item or a private-network HTTP file, preserve a direct-play input, or prepare and verify a TV-compatible copy. All routes require the existing source token in the `token` query parameter.

## Create or reuse a job

`POST /api/prepare?token=…`

Desktop catalog input:

```json
{
  "preparationKey": "prep-v1:stable-client-key",
  "source": 0,
  "path": "Movies/example.mkv",
  "intent": "play",
  "client": "beanhouse-tv"
}
```

Android or another private HTTP source:

```json
{
  "preparationKey": "prep-v1:stable-client-key",
  "url": "http://192.0.2.20:8790/file/placeholder",
  "name": "example.mkv",
  "size": 123456789,
  "sha256": "optional-64-character-lowercase-or-uppercase-hex",
  "hashUrl": "http://192.0.2.20:8790/hash/placeholder",
  "intent": "save",
  "client": "beanhouse-android"
}
```

`inputUrl` is accepted as an alias for `url`. URL inputs take precedence over `source`/`path` and must use HTTP(S) on loopback, link-local, RFC1918, Tailscale CGNAT, IPv6 ULA, or `.local`. URL inputs require `name` with a supported media extension and a positive byte `size`.

`preparationKey` is required, URL-safe, and 8–128 characters. Repeating a key with the same input returns the existing job. A key used for a different input returns `409 PREPARATION_KEY_CONFLICT`. `retry: true` recreates terminal failed or canceled jobs.

New queued/running jobs return HTTP 202. Reused jobs and immediate direct-play results return HTTP 200. A media rejection discovered while initializing returns HTTP 422 with the same terminal job envelope.

## Job envelope

```json
{
  "schemaVersion": 1,
  "id": "prep-0123456789abcdef01234567",
  "preparationKey": "prep-v1:stable-client-key",
  "state": "transcoding",
  "phase": "Converting video",
  "progress": 42.3,
  "etaSeconds": 91,
  "createdAt": "2026-07-14T00:00:00.000Z",
  "updatedAt": "2026-07-14T00:00:04.000Z",
  "plan": {
    "action": "transcode",
    "container": "mp4",
    "reason": "The source codec requires conversion."
  },
  "input": {
    "source": "0",
    "path": "Movies/example.mkv",
    "name": "example.mkv",
    "size": 123456789,
    "modified": 1770000000000
  }
}
```

States are `probing`, `queued`, `remuxing`, `transcoding`, `verifying`, `ready`, `failed`, and `canceled`. Progress is 0–100. ETA is present only when FFmpeg has enough timing data.

A ready output is:

```json
{
  "output": {
    "name": "example.tv.mp4",
    "size": 100000000,
    "url": "/prepared/prep-0123456789abcdef01234567?token=…",
    "hashUrl": "/api/prepare/prep-0123456789abcdef01234567/hash?token=…",
    "probeUrl": "/api/prepare/prep-0123456789abcdef01234567/probe?token=…",
    "sha256": "64-character-hex",
    "directPlay": false
  }
}
```

Direct-play jobs use the original media URL, set `directPlay: true`, and do not run FFmpeg or duplicate the file. Desktop inputs include their existing hash and probe URLs. Private URL inputs propagate an optional client-provided SHA-256/hash URL.

Failures include `error: {code, message, retryable}`. Admission errors include `PREPARE_OVERLOAD`, `INSUFFICIENT_STORAGE`, and `CACHE_CAPACITY`.

## Poll, cancel, and consume

- `GET /api/prepare/:id?token=…` returns the latest envelope.
- `HEAD /api/prepare/:id?token=…` returns the same headers without a body.
- `DELETE /api/prepare/:id?token=…` cancels a queued or running job and returns its envelope. Active FFmpeg receives SIGTERM, then SIGKILL after a grace period if needed.
- `GET|HEAD /prepared/:id?token=…` serves a prepared file and supports single byte ranges, suffix ranges, `206`, `Content-Range`, `Accept-Ranges`, and `416`.
- `GET|HEAD /api/prepare/:id/hash?token=…` returns `{algorithm:"sha256", sha256, size}`.
- `GET|HEAD /api/prepare/:id/probe?token=…` returns the verified FFprobe document with its compatibility classification.

Prepared output is written to a unique temporary file, re-probed through the same TV compatibility profile, hashed, and atomically renamed before a job becomes ready. Metadata uses an atomic sidecar file, allowing the stable preparation key to reuse a verified cache entry after a server restart.

## Resource controls

- `BEANHOUSE_PREPARE_DIR` — cache directory (default `./prepared`).
- `BEANHOUSE_PREPARE_CONCURRENCY` — simultaneous FFmpeg jobs (default 1, max 8).
- `BEANHOUSE_PREPARE_QUEUE` — additional pending jobs (default 8, max 128).
- `BEANHOUSE_PREPARE_MIN_FREE_BYTES` — disk space retained after admission (default 2 GiB).
- `BEANHOUSE_PREPARE_CACHE_BYTES` — maximum prepared-cache footprint (default 100 GiB).
- `BEANHOUSE_FFMPEG_PATH` / `BEANHOUSE_FFPROBE_PATH` — executable overrides.

Every variable is also honored under its legacy `BEAMTV_*` name; the `BEANHOUSE_*` name wins when both are set.

Structured `prepare_*` events record job ID, action, state, byte counts, admission, cache, cancellation, and failure outcomes without logging source URLs or tokens.
