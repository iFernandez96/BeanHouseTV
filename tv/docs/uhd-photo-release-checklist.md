# UHD photo release checklist

Use only after device access is explicitly authorized.

## Deploy

- Commit or snapshot both working trees and record the sender and TV revisions.
- Confirm the candidate WGT hash printed by `tools/deploy-tv.sh` and retain its
  `.tv-artifacts/BeanHouseTV-<version>-<sha>.wgt` archive.
- Retain the known previously installed fallback:
  `.tv-artifacts/BeanHouseTV-0.6.3-1559ecd04e7b1407e118c005c9bb2103d5d28dba43c5d09f2d9d7e6173c3bbe6.wgt`.
  It is an earlier 0.6.3 build, not the latest installed build, so confirm that
  this fallback level is acceptable before deployment.
- Restart `beanhouse-sender.service`; require an active service, a successful
  token-gated `/api/health`, and no startup/shutdown or image-video errors.
- From `beanhouse-tv`, run `tools/deploy-tv.sh --install`. Record its exact
  printed SHA-256 and archive path. Do not deploy the phone unless separately
  requested.

## Physical verification

- Open representative JPEG, PNG, WebP, portrait, landscape, and very large
  photos. The browser preview must appear immediately and remain visible until
  the UHD frame is presented; no black flash is acceptable.
- Require the TV sequence `uhd_request_submitted` -> `uhd_job_ready` ->
  `uhd_open_completed` -> `uhd_prepare_completed` -> `uhd_play_requested` ->
  `uhd_first_frame_presented`, with 3840x2160, HEVC Main10, and bit depth 10.
- Reopen the same photo and require `image_video_cache_hit` without another
  source-stage or encode span. Change the source file and require a different
  cache ID and a rebuild.
- Navigate forward/back repeatedly. Confirm one AVPlay owner, one server-only
  next-photo warm job, responsive controls, no stale-frame reveal, and no RAM
  pressure warning.
- Leave during a cold preparation, press Back, background/foreground the app,
  and transition image -> video -> image. Require bounded cancellation/cleanup,
  retained fallback, normal video start, and no AVPlay overlap.
- Confirm AVPlay range requests complete successfully and diagnostics contain
  stream status/bytes/outcome without URLs, tokens, or image keys.
- Recheck source thumbnails, filter/sort, Play all/Shuffle/Next, normal video
  playback, seeking, and subtitle selection before accepting the build.
- Export combined diagnostics and retain the installed WGT hash with the
  acceptance notes.

## Rollback

- Fast TV rollback: reinstall the retained fallback WGT with the same Tizen
  certificate/profile, then run `uyFx2sjYOv.BeanHouseTV` and repeat one photo,
  one video, controller navigation, and source-thumbnail smoke check.
- Sender rollback: restore the recorded pre-deploy sender revision, restart
  `beanhouse-sender.service`, and require a healthy `/api/health` response.
- Preserve failure diagnostics and the rejected candidate archive. Do not
  delete the image-video cache until the evidence is collected.
