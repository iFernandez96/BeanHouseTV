# BeanHouseTV

BeanHouseTV is a local-first media system for Samsung TVs. It combines a Tizen receiver, an Android sender/controller, and a Node.js sender service with a browser controller.

## Architecture

- [`tv/`](tv/) — Samsung Tizen receiver with AVPlay video, instant photo previews, seamless UHD handoff, sliding-window photo preparation, source browsing, filters, sorting, thumbnails, and spatial remote navigation.
- [`android/`](android/) — Android sender/controller and phone media source with range streaming, thumbnails, catalog pagination, controller acknowledgements, and diagnostics.
- [`sender/`](sender/) — Node.js signaling, browser controller, media preparation, UHD photo-video caching, catalog routing, cancellation, and same-clock command telemetry.
- [`tools/`](tools/) and [`release/`](release/) — local-only public release verification, safety scanning, and sanitized metadata. Device deployment needs explicit owner authorization and private rollback material that is intentionally absent here.

## Requirements

- Node.js 22
- JDK with the Android SDK/API and build tools expected by [`android/build-apk.sh`](android/build-apk.sh)
- Tizen Studio CLI and an owner-controlled signing profile for signed WGT verification
- Chromium for the sender browser suite

Copy [`.env.example`](.env.example) to an ignored local configuration source or export equivalent variables. The repository contains no working credential, device address, signing key, or deployment target.

## Local verification

```sh
cd sender && npm ci && npm test && npm run test:browser
cd ../android && ./build-apk.sh
cd ../tv && ./tools/run-tests.sh
cd .. && node --test tools/public-release-orchestrator.test.mjs
node tools/public-safety-scan.mjs
node tools/public-release-orchestrator.mjs --dry-run --metadata-only
```

The full reproducible signed-build gate is:

```sh
./tools/verify-public-release.sh
```

It is local-only and never uses ADB, SDB, Tizen install/run, remote input, service control, or live sender endpoints.

## Release status

The public `0.7.0` line is a sanitized squash derived from three exact private canonical commits. Provenance and exclusions are recorded in [`docs/LINEAGE.md`](docs/LINEAGE.md), [`docs/SANITIZATION.md`](docs/SANITIZATION.md), and the machine-readable [`release/public-provenance.json`](release/public-provenance.json). Signed APK/WGT files, rollback bundles, private histories, device evidence, and owner configuration are not published.

No license file is included because the imported projects did not contain a license that clearly authorized adding one.
