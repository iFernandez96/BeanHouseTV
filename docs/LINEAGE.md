# Sanitized lineage

This monorepo was created as a new, squashed public history. No original commit, tag, tree root, private ref, or history relationship is imported or reachable. Unchanged public-safe files are content-addressed, so their blob IDs can legitimately equal the corresponding safe blobs in the private repositories; that does not connect the histories.

| Component | Canonical commit | Canonical tree | Files | Deterministic `git archive` SHA-256 |
|---|---|---|---:|---|
| Android | `39a3476cac5527d667a018f5538ba2213c79140e` | `299c3db5253d812957d1147cfe0e2c2cb26e63f4` | 329 | `f8552571cc1d9cd1e122a2d5f93774a3de09261ef24af2a8ce5dfa374b1b9d5b` |
| Sender | `b831a9cbaaa454f0a901361fd65a61c1cddf7c6f` | `abed55562a8197ffdbf8c05b51ec17c7dd786487` | 115 | `6199849c6d3aefed20b644e100efd8ac230e71105d01e5fb45f762ae299c13e7` |
| TV | `80657e587cf5287128c2595b432478ad0d812f9e` | `e19b47b8c06248e02ae9278f9146c0fd6c6caa6a` | 225 | `b4eb460e8378d225d9e8d6c463823c71082e0a0e2a8789044f59b2b867e2dbcd` |

The imports were produced with `git archive <exact-commit>` into `android/`, `sender/`, and `tv/`. All differences from those archives are limited to public packaging, secret/configuration injection, replacement of machine/device-specific values with inert examples, public documentation, removal of generated evidence/media, and tests for those changes.

Private feature branches were proven strict ancestors of the canonical tips before export. Their original commits, tags, rollback binaries, signing evidence, and device logs remain offline. Public archive tags are metadata labels on sanitized commits only; they do not reproduce or expose private objects.
