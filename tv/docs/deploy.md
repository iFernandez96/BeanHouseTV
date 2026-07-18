# TV build and authorized deployment

The TV widget is built and verified offline by default. The repository does
not contain a device address, signing profile, certificate fingerprint, or
connection credential.

## Offline signed build

Configure the Tizen CLI and a signing profile in your local environment, then
run the build without `--install`:

```sh
export TIZEN_CLI=/path/to/tizen
export TIZEN_CERT_PROFILE=LocalSigningProfile
export SOURCE_DATE_EPOCH=1700000000
tools/deploy-tv.sh
```

`tools/deploy-tv.sh` runs every host test, stages only the widget payload,
normalizes timestamps, signs with the locally configured profile,
deterministically repacks the WGT, verifies every payload path and byte, and
prints its SHA-256. Output under `.tv-build-stage/` and `.tv-artifacts/` is
local-only and ignored by Git.

Set `TV_EXPECTED_AUTHOR_FINGERPRINT` and
`TV_EXPECTED_DISTRIBUTOR_FINGERPRINT` locally when a release must be pinned to
a known signing identity. Those values are deliberately not committed.

## Device boundary

Do not invoke installation directly. Owner-authorized deployment is performed
by the repository's fail-closed release orchestrator. Even when `--install` is
specified, the TV tool refuses device contact unless all of these are present:

- `BEANHOUSE_PUBLIC_ORCHESTRATOR=1`;
- an owner-only `TV_AUTHORIZATION_FILE` that binds a fresh nonce and expiry to
  the exact WGT SHA-256;
- explicit `SDB_CLI` and `TV_ADDR` values supplied at runtime.

The authorization expires within 15 minutes and must have mode `0400` or
`0600`. Local build and test commands never invoke SDB, install, or launch.

## Reproducibility and safety

Build twice from clean stages with the same source, signing identity, and
`SOURCE_DATE_EPOCH`; both WGT hashes must match. Package verification rejects
duplicate or unsafe paths, hidden files, recursive build output, nested WGTs,
development directories, and any payload byte that differs from the clean
stage manifest.

Private signing material, signed release packages, device logs, runtime
backups, rollback packages, device identifiers, and physical-test evidence are
intentionally excluded from the public repository.
