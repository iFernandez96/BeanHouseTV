# UHD photo-video preparation API

This dedicated API converts one photo into a short AVPlay-compatible UHD MP4.
It is separate from `/api/prepare`: the output is always a 3840x2160,
24 fps, one-second HEVC Main10 (`hvc1`, `yuv420p10le`) video. The source photo
is fitted without cropping or upscaling and centered on a black panel-sized
canvas. SDR photos remain BT.709 SDR; 10-bit encoding avoids an extra 8-bit
video quantization step but does not falsely label the photo HDR.

All routes require the existing source token in the `token` query parameter.

## Create or reuse

`POST /api/image-video?token=...`

Phone/private-network input:

```json
{
  "imageKey": "photo-stable-content-id",
  "url": "http://192.0.2.20:8790/source/media?document=photo.jpg",
  "name": "photo.jpg",
  "size": 2470000,
  "modified": 1784332800000
}
```

Desktop catalog input:

```json
{
  "imageKey": "desktop-source-and-path-id",
  "source": "0",
  "path": "Photos/2026/photo.jpg",
  "modified": 1784332800000
}
```

`imageKey` is required, URL-safe, and 8-128 characters. It must identify the
same logical photo across reconnects; `modified` and `size` create a new cache
identity when that photo changes. Size is the fallback invalidator when the
source cannot supply a modification timestamp. A phone URL may carry a temporary
access token and may change without invalidating a ready result. URL input is restricted to the same
private/local HTTP(S) address ranges as video preparation. `name` is required
when the URL path does not end in a supported image extension.

The response is HTTP 202 while queued or transcoding, HTTP 200 when ready,
HTTP 422 for a terminal failure, and HTTP 409 for a canceled reused job:

```json
{
  "schemaVersion": 1,
  "id": "photo-0123456789abcdef01234567",
  "imageKey": "photo-stable-content-id",
  "state": "ready",
  "phase": "Ready for UHD playback",
  "progress": 100,
  "plan": {
    "codec": "hevc",
    "profile": "main10",
    "bitDepth": 10,
    "width": 3840,
    "height": 2160,
    "durationSeconds": 1,
    "frameRate": 24,
    "container": "mp4",
    "sampleEntry": "hvc1"
  },
  "output": {
    "url": "/image-video/photo-0123456789abcdef01234567?token=...",
    "mime": "video/mp4",
    "codec": "hevc",
    "profile": "main10",
    "bitDepth": 10,
    "width": 3840,
    "height": 2160,
    "durationSeconds": 1,
    "frameRate": 24,
    "size": 235000
  }
}
```

States are `queued`, `transcoding`, `ready`, `failed`, and `canceled`.

## Poll, cancel, and stream

- `GET|HEAD /api/image-video/:id?token=...` returns the current envelope.
- `DELETE /api/image-video/:id?token=...` cancels queued or active work. Active
  FFmpeg receives SIGTERM and then SIGKILL after three seconds if necessary.
- `GET|HEAD /image-video/:id?token=...` serves a ready MP4 with byte-range,
  suffix-range, `206`, `Content-Range`, `Accept-Ranges`, and `416` support.

Jobs are serialized because UHD x265 encoding has high transient memory use.
The cache is persistent across sender restarts, LRU-bounded, and never evicts a
file while the TV is streaming it. A restart cache hit is revalidated with
FFprobe before reuse; corrupt media or mismatched sidecar metadata is removed
and rebuilt. Partial and orphaned artifacts are swept.

Configuration:

- `BEANHOUSE_IMAGE_VIDEO_DIR` (default `BEANHOUSE_PREPARE_DIR/image-video`)
- `BEANHOUSE_IMAGE_VIDEO_QUEUE` (default 8, maximum 64)
- `BEANHOUSE_IMAGE_VIDEO_MIN_FREE_BYTES` (default 512 MiB)
- `BEANHOUSE_IMAGE_VIDEO_CACHE_BYTES` (default 2 GiB)
- `BEANHOUSE_IMAGE_VIDEO_MAX_SOURCE_BYTES` (default 64 MiB)
- `BEANHOUSE_IMAGE_VIDEO_TIMEOUT_MS` (default 60 seconds)

Structured `image_video_*` events record queueing, source staging, cache
validation/hits/invalidations/evictions, encoding and output-verification
duration, range-stream outcomes, cancellation stage, output properties, and
failures. Source URLs, tokens, and `imageKey` values are not logged.
