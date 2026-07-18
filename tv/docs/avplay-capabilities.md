# AVPlay capability assessment

This assessment is based on the locally installed Samsung TV SDK interface at
`<local-tizen-sdk>`.
No TV or phone was contacted while validating these APIs.

## Implemented

- Playback speed uses `webapis.avplay.setSpeed(long)`. The SDK documents integer
  rates `1x`, `2x`, `4x`, `8x`, `16x`, and `32x` (and reverse equivalents), not
  the fractional `0.5x` or `1.5x` rates common to HTML video. BeanHouse exposes
  conservative positive `1x`, `2x`, and `4x` choices and handles per-stream
  rejection without disrupting playback.
- External subtitle selection uses `setExternalSubtitlePath`. Local sidecars are
  discovered next to TV files. Remote sidecars are downloaded through the Tizen
  Download API into a bounded local cache, validated as supported subtitle text,
  then handed to AVPlay as a local URI. Cache entries are limited by age, count,
  and bytes; least-recently-used entries are pruned. A failed cache/download or
  AVPlay selection remains isolated from video playback.

## Platform constraints

- The SDK explicitly describes `setExternalSubtitlePath` as accepting a local
  subtitle URI. BeanHouse follows its recommended Download API path for network
  subtitles rather than depending on non-portable direct HTTP acceptance.
  Physical firmware acceptance of each cached subtitle format still requires a
  TV test; the app reports a rejected sidecar and keeps the video playing.
- AVPlay exposes track inventory through `getTotalTrackInfo`, but the installed
  interface has no chapter metadata API. Chapters can only be added reliably if
  the desktop/phone catalog extracts and supplies them as separate metadata.
- AVPlay has no seek-preview frame or thumbnail-at-time API. The existing seek
  preview therefore shows an exact target timestamp. Image previews would need
  a server-generated storyboard or timestamp thumbnail endpoint and a cache;
  the current first-frame catalog thumbnail cannot provide accurate seek frames.
