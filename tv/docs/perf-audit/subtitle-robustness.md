# Subtitle display robustness — root-cause analysis

Owner report: subtitles are detected and listed in the player menu, but never
actually render during playback on the Samsung QLED (Tizen 9, example-tv).

## What the code does today (traced end to end)

1. **Discovery.** `discoverAdjacentSubtitles` (js/app.js) lists the video's
   parent directory, maps sidecars through `mediaParity.subtitleLabel` /
   `validatedSrtLabel`, resolves each to an absolute local path via
   `absoluteSubtitlePath` (raw `/...` form, `file://` stripped), and content-
   validates SRT sidecars with `BeanHouseSubtitleCache.validateInspection`.
   Remote items carry `externalSubtitles` from the sender catalog
   (`/subtitle?...` URLs, served as raw file bytes; SRT is validated
   server-side at fetch time with 422 on invalid).
2. **Preparation.** `preparePlaybackSubtitle` picks the preferred track before
   `openPlayer`. Remote tracks go through `BeanHouseSubtitleCache.prepare`:
   `tizen.download` into `wgt-private/beanhouse-subtitles`, size/content-type/
   sample validation, LRU+TTL pruning, then `adapter.localUri` returns the raw
   absolute path.
3. **Attach.** `openAvplay` calls `webapis.avplay.setExternalSubtitlePath(path)`
   immediately after `open()` and before `prepareAsync()` — the documented
   lifecycle point. Mid-playback selection (`selectExternalSubtitle`) re-calls
   it when the prepared index changes.
4. **Selection.** After `prepareAsync` succeeds, `inspectTracks` reads
   `getTotalTrackInfo`, and `activateInitialSubtitles` →
   `selectInitialSubtitles` picks embedded (`setSelectTrack('TEXT', idx)`) or
   external tracks, with `setSilentSubtitle(false)` on enable. Default is ON
   (`beanhouse:subtitles !== 'false'`) with first-track fallback.

All of that works — which is exactly why the tracks are "detected".

## Root cause: the app never renders cue text

**AVPlay does not draw subtitles.** For both embedded TEXT tracks and external
sidecars, the Tizen AVPlay engine delivers each cue to the application through
the `onsubtitlechange(duration, text, ...)` callback registered via
`webapis.avplay.setListener`, and the application must paint the text itself.

- The `setListener` call in `openPlayer` registers `onbufferingstart`,
  `onbufferingprogress`, `onbufferingcomplete`, `onstreamcompleted`, and
  `onerror` — **no `onsubtitlechange`**. (`grep -rn onsubtitlechange js/ index.html`
  returns nothing.)
- There is **no subtitle/caption element** anywhere in `playerMarkup`,
  `index.html`, or `css/app.css`.

So track selection succeeds, `setSilentSubtitle(false)` enables cue delivery,
AVPlay fires cue events into a listener slot that does not exist, and nothing
ever appears on screen. This exactly matches "detected but never displays",
for every subtitle kind (embedded, local sidecar, remote cached).

## Secondary weaknesses found while tracing

1. **Suspend/restore drops external subtitles silently.**
   `restoreSuspendedPlayback` calls `webapis.avplay.restore()` but never
   re-applies `setExternalSubtitlePath`. Firmware is known to drop the external
   subtitle source across suspend/restore; `preparedExternalSubtitlePos` still
   claims the path is attached, so nothing re-attaches it.
2. **Single path form, silent failure.** `setExternalSubtitlePath` is called
   with the raw absolute path only. The SDK documents "local URI"; firmwares
   differ on raw path vs `file://` URI acceptance. If the call throws, the
   failure is logged but there is no fallback form and (outside the remote-
   cache path) no user-visible signal — `selectExternalSubtitle` just returns
   `false`.
3. **No normalization of downloaded subtitle files.** The Tizen Download API
   writes the sender bytes verbatim. A UTF-8 BOM or lone-CR line endings can
   break AVPlay's SRT parser on some firmware. Validation strips the BOM
   *for validation only* (`validateInspection` sample handling), so a file can
   validate here and still fail to parse inside AVPlay.
4. **Cue lifecycle across seek/stop was unhandled** (moot until cues render,
   but required once they do): stale cue text must clear on seek, track
   change, off, suspend, stop/complete/fail.
5. **Raw markup risk.** SRT commonly carries `<i>`, `<b>`, `<font>` and ASS
   `{\an8}`-style override tags; cue text handed to the DOM must be sanitized
   (render `<i>/<b>/<u>`, strip the rest) and must never be injected as raw
   HTML.

## Evidence

- js/app.js `openPlayer` setListener block: five callbacks, no
  `onsubtitlechange` (pre-fix).
- js/app.js `playerMarkup`: no caption element (pre-fix); css/app.css has no
  subtitle style.
- docs/avplay-capabilities.md documents the attach/caching design but never
  mentions cue rendering — the gap was in the design, not a regression.
- Sender `/subtitle` endpoint (beamtv-sender/server.js) serves raw file bytes
  with mtime-cached `validateSrt` (422 on invalid). The deferred-validation
  perf change is not the cause: an invalid SRT now 422s at download time,
  which the TV cache already surfaces as `remote_subtitle_cache_failed` with a
  toast. Valid SRTs reach the TV unchanged.

## Fix shape (implemented in this branch)

1. New pure module `js/subtitle-render.js`: text normalization (BOM/CRLF),
   cue sanitization (`<i>/<b>/<u>` kept, everything else stripped, multi-line
   → `<br>`), attach path-form fallback ordering, and a cue state machine
   (show/expire/clear across seek, suspend, track change) — all unit-tested.
2. `onsubtitlechange` listener + dedicated cue overlay element (10-ft font,
   shadowed/outlined, bottom-centered, hidden when empty), cleared across
   seek/suspend/track-change/stop.
3. Attach fallback chain (raw path → `file://` URI) with one structured WARN
   naming every form tried, plus a "Subtitles unavailable" toast instead of
   silent failure; first-cue-rendered INFO log so display success is visible
   in Diagnostics.
4. Re-attach the external subtitle path after `restore()`.
5. Normalize downloaded subtitle files (strip BOM, normalize line endings)
   before they are validated and handed to AVPlay.

## On-device confirmation required

Cue delivery (`onsubtitlechange`) and firmware path-form acceptance cannot be
exercised off-device; see the verification checklist in the PR/report and the
sdb Web Inspector recipe in docs/deploy.md.
