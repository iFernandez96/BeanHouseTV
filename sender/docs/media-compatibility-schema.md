# Samsung media compatibility contract

`GET /api/probe` preserves the existing ffprobe `format` and `streams` members and adds a `compatibility` member. The compatibility decision is produced by the pure `classifyProbe(rawProbe, { fileName })` function in `media-compatibility.js`; it performs no I/O and can be reused by other sender consumers. Consumers should supply the filename because ffprobe reports Matroska and WebM with a shared demuxer name.

The target is the anonymized `SAMSUNG_2025_UHD_REFERENCE` capability profile, mapped to Samsung model group `25TV_PREMIUM4`. The classifier starts with Samsung's published model-group limits and adds a narrow owner-verified firmware override for HEVC Main10/HDR10. Controlled HEVC Main10 samples at 1080p and 3840x2160, including HDR10/PQ and a 60 fps 65.9 Mbps stream, were verified on the private reference device before public export. Missing or ambiguous evidence remains `unknown`, not a positive compatibility claim.

References:

- [Samsung 2025 TV video specifications](https://developer.samsung.com/smarttv/develop/specifications/media-specifications/2025-tv-video-specifications.html)
- [Samsung TV model groups](https://developer.samsung.com/smarttv/develop/specifications/tv-model-groups.html)

## Response shape

```json
{
  "format": { "format_name": "mov,mp4,...", "duration": "123.4", "bit_rate": "..." },
  "streams": ["the enriched raw ffprobe streams"],
  "compatibility": {
    "schemaVersion": 1,
    "target": {
      "manufacturer": "Samsung",
      "model": "SAMSUNG_2025_UHD_REFERENCE",
      "year": 2025,
      "modelGroup": "25TV_PREMIUM4",
      "specification": "https://...",
      "modelGroups": "https://..."
    },
    "decision": "direct_play",
    "green": true,
    "summary": "Direct play is supported by the anonymized 2025 UHD reference profile.",
    "requirements": {
      "remux": false,
      "videoConversion": false,
      "audioConversion": false
    },
    "reasons": [
      {
        "code": "profile_match",
        "severity": "info",
        "message": "Container and stream limits match the published Samsung profile."
      }
    ],
    "media": {
      "container": { "name": "mp4", "extension": ".mp4", "ffprobeNames": ["mov", "mp4"] },
      "durationSeconds": 123.4,
      "bitrate": 12000000,
      "video": [
        {
          "index": 0,
          "codec": "h264",
          "profile": "High",
          "level": 41,
          "width": 1920,
          "height": 1080,
          "pixelFormat": "yuv420p",
          "bitDepth": 8,
          "frameRate": 23.976,
          "bitrate": 11500000,
          "bitrateSource": "stream",
          "colorTransfer": "bt709",
          "colorPrimaries": "bt709",
          "colorSpace": "bt709",
          "hdr": "sdr",
          "codecTag": "avc1"
        }
      ],
      "audio": [
        {
          "index": 1,
          "codec": "aac",
          "profile": "LC",
          "channels": 2,
          "channelLayout": "stereo",
          "sampleRate": 48000,
          "bitrate": 192000,
          "language": "eng"
        }
      ],
      "subtitles": [
        {
          "index": 2,
          "codec": "subrip",
          "language": "eng",
          "title": "English",
          "forced": false,
          "default": true
        }
      ]
    }
  }
}
```

## Decision semantics

- `direct_play`: container, primary video, and at least one usable audio path satisfy the target profile. This is the only decision with `green: true`.
- `remux_needed`: encoded streams fit, but the container must change without re-encoding.
- `conversion_needed`: a known codec, profile, level, bit depth, resolution, frame rate, bitrate, channel count, or sample rate requires re-encoding.
- `unsupported`: there is no video program to play.
- `unknown`: required metadata is absent, the codec/container is unidentified, or a characteristic is outside the documented capability profile.

Consumers must branch on `decision`, not text in `summary` or `reasons`. Reason `code` values are stable machine-readable identifiers; `message` is display text. `green` is redundant by design and is always equivalent to `decision === "direct_play"`.

## Bit-depth behavior during preparation

Direct-play and remux plans copy the compressed video stream byte-for-byte, so
its bit depth and HDR signalling are unchanged. When video conversion is
required, ordinary 8-bit SDR sources retain the established H.264 High/yuv420p
path. A source reported as 9- or 10-bit, HDR10/PQ, or HLG is instead prepared as
HEVC Main10/yuv420p10le in an `hvc1` MP4, with the source transfer,
primaries, and matrix signalling passed to the encoder. The output is limited
to 3840x2160, 60 fps, and 60 Mbps, within the physically verified Q7F envelope.

The TV path is verified only through 10 bits. Sources above 10 bits are reduced
to a 10-bit Main10 output; they are not claimed to be preserved losslessly.
HDR10 mastering-display and content-light side data are not currently modeled
by the probe contract, so only color transfer/primaries/matrix signalling is
guaranteed across a conversion. FFmpeg must include the `libx265` encoder; if it
does not, preparation fails with the non-retryable
`HEVC_ENCODER_UNAVAILABLE` diagnostic instead of falling back to 8-bit.

The first non-attached-picture video stream is the evaluated primary video stream. All audio and subtitle tracks are inventoried. If at least one audio track is directly usable, unsupported alternate tracks are reported but do not force whole-file conversion. Image-based or unverified subtitle codecs are warnings because subtitles are optional for video playback.
