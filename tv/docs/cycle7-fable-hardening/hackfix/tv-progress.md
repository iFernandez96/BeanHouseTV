# Cycle 7 — TV hack-audit code-only fixes (progress)

Worktree: `../beanhouse-tv-hackfix`  ·  Branch: `cycle7/tv-hackfix` (from `cycle7/tv-hardening`)

Scope: implement ONLY the two code-only fixes below. Do NOT bump version literals
(config.xml / app.js appVersion stay `0.6.3`). Do NOT deploy to the TV.

Audit sources (workspace root, one level up from beanhouse-tv):
- `docs/cycle7-fable-hardening/hack-audit/03-tv-avplay.md` (HK3)
- `docs/cycle7-fable-hardening/hack-audit/07-protocol-datamodel.md` (F5 — the ~60 localStorage keys / loadJson corruption swallow)

## Items

- [DONE] **HK3 — undebounced relative `seekBy`** (audit 03).
  On-screen ±10s buttons (`activatePlayerControl` -> `seekBy(±10000)`) fired an
  immediate native `seekTo` per press with no coalescing, risking overlapping
  in-flight seeks (Samsung firmwares error / reorder). The phone app-control
  relative-seek adapter (`adapters.seekBy` in app.js) already delegated to the
  debounced `previewSeek`. Fix: made the `seekBy` function itself delegate to
  `previewSeek(delta)`, so every relative-seek entry point now flows through the
  existing `previewSeek`/`commitSeek` accumulator (~280ms trailing commit) that
  FF/RW/D-pad already use. Reused existing machinery; no new coalescer invented.
  Updated 3 stale unit tests that asserted the old direct-seekTo behavior
  (`cycle-6-loop-2-tv-robustness`, `playback-focus-ux`, `tizen-player-helper-order`).
  Commit: `a138035`

- [DONE] **F5 — untyped `beanhouse:*` localStorage keys + silent corruption swallow** (audit 07).
  `loadJson(key,fallback)` did `catch(e){return fallback;}` — a corrupt/truncated
  entry was indistinguishable from "never set" (silent data loss, no telemetry, no
  quarantine). Fix: `loadJson` now returns fallback silently only for an absent/empty
  value; a value that fails `JSON.parse` is preserved under `<key>:corrupt-<ts>`, the
  original is removed (no re-quarantine loop), and a structured `storage_value_corrupt`
  warning is emitted. Boot-time reads (before the log subsystem is up) buffer their
  warnings in `loadJsonCorruptQueue` and replay them at `app_start`
  (`flushLoadJsonCorruptQueue`). All ~60 existing `beanhouse:*` keys keep working.
  Chose the "at minimum" path from the brief (harden `loadJson`) over a full
  settings-store rewrite — safest given no on-device testing and 60 call sites.
  Added `webUnitTest/cycle-7-hackfix.test.js` (6 host tests) covering both fixes.
  Commit: `5141bbf`

  Deferred (not silent-data-loss, so out of the "at minimum" scope): a central `KEYS`
  registry + top-level `beanhouse:schema-version` migration runner. The corruption
  swallow — the actual data-loss risk in F5 — is fixed.

## Skipped (out of scope per brief)

- **HK1** (subtitle-delay delta baseline / absolute-vs-cumulative firmware contract)
  — SKIPPED: needs on-device verification (TV off). Samsung docs say
  `setSubtitlePosition` is ABSOLUTE, contradicting the current delta model; must not
  change blind.
- **HK2, HK4, HK5, HK6, HK7** — not in the assigned two-fix scope for this pass.
- Audit 07 **F1** (`JsonField` scanner), **F2/F3/F4** — Android, other repo; out of scope.

## On-device follow-up flags

- HK3: overlapping-`seekTo` firmware behavior is only truly verifiable on hardware
  (TV off). The accumulate/commit math is host-tested; the fix is behaviorally
  conservative (reuses the already-shipped debounced path).
