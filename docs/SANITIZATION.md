# Public sanitation report

The public tree was reconstructed from deterministic archives of the three canonical commits, then sanitized without importing Git history. [`release/public-provenance.json`](../release/public-provenance.json) records a SHA-256 and provenance class for every published component file.

| Component | Canonical unchanged | Canonical sanitized | Public additions | Canonical exclusions |
|---|---:|---:|---:|---:|
| Android | 245 | 62 | 3 | 22 |
| Sender | 67 | 47 | 2 | 1 |
| TV | 149 | 50 | 1 | 26 |

Excluded categories are private configuration and device evidence, generated screenshots/storyboards, personal artwork, signed/build outputs, historical local audit material, diagnostics, logs, runtime caches, and nested repository material. Paths and contents of excluded sensitive material are intentionally not published.

The retained PNG, GIF, and WebP files under `tv/assets/` are application UI artwork from the canonical source, not user media or device evidence. The staged and reachable-history safety scan covers credentials, private keys, authorization values, personal paths/identity, private and carrier-grade addresses, hardware addresses, device models, signing artifacts, logs, runtime evidence, video media, oversized files, symlinks, and non-commit tag targets. Every category must report zero.
