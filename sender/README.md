# BeanHouseTV sender

The sender provides the local WebSocket signaling service, browser courier UI,
source catalog, thumbnails, range streaming, media preparation, UHD photo-video
preparation, and correlated controller telemetry for BeanHouseTV 0.7.0.

## Local configuration

Node 22.x is required. The service fails closed unless the owner supplies a
source token explicitly:

```sh
export BEANHOUSE_SOURCE_TOKEN='replace-with-a-random-local-secret'
npm ci
npm start
```

No credential is embedded in the source. `BEAMTV_SOURCE_TOKEN` is intentionally
not accepted as a fallback. Other useful settings include
`BEANHOUSE_HOST`, `BEANHOUSE_PORT`, `BEANHOUSE_MEDIA_ROOTS`,
`BEANHOUSE_DIAGNOSTICS_DIR`, `BEANHOUSE_PREPARE_DIR`, and
`BEANHOUSE_APK_PATH`. See the root `.env.example` for placeholders.

## Local verification

```sh
npm ci
npm test
npm run test:browser
```

The tests use loopback-only isolated runtimes and inject inert test tokens.
`npm run audit:tv-navigation` is a physical-device tool and is not part of the
local suite. It requires an explicit `BEANHOUSE_TV_HOST` and owner authorization;
it contains no default device address.
