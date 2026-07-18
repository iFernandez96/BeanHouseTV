# Cycle 7 sender hack-fix progress

Worktree: `../beanhouse-sender-hackfix`  ·  Branch: `cycle7/sender-hackfix` (from `cycle7/sender-hardening`)

Implementing the code-only fixes from the hack audit
(`docs/cycle7-fable-hardening/hack-audit/05-media-pipeline.md`, `06-security-trust.md`).
Each fix is committed atomically after `npm test` passes (full suite, real exit code checked).

| Fix | Source | Description | Status |
|-----|--------|-------------|--------|
| ST-2 | 06 | Constant-time token compare (`crypto.timingSafeEqual` via `tokenMatches()`) | DONE (9ebd41f) |
| ST-8 | 06 | Remove loopback `remoteAddress` OR-bypass in `sourceAdminAuthorized` | REVERTED / DEFERRED (desktop token provisioning required) |
| ST-7 | 06 | Require the token on the `/api/logs` write endpoint | SKIPPED (see below) |
| F1 | 05 | Require a real 404 signal in `classifyProbeFailure` (drop bare `not found`) | DONE (1c1203a) |
| F5 | 05 | Route thumbnails through `BoundedWorkQueue` instead of the hand-rolled queue | DONE (31b4b2b) |
| F6 | 05 | Seek thumbnails to ~10%-of-duration (clamped) instead of `-ss 0.1` | DONE (44aa967) |
| F4 | 05 | Mid-run disk guard + ENOSPC->INSUFFICIENT_STORAGE mapping in prepare | DONE (f9543a0) |
| F2 | 05 | Pin actively-streamed prepared files against eviction (refcount) | DONE (0bbd90a) |

Legend: TODO / DONE(hash) / SKIPPED(reason) / REVERTED / DEFERRED(reason).

## SKIPPED: ST-7 (require token on /api/logs)

Skipped as too risky to ship server-only. The shipped TV widget and phone build
POST to `/api/logs` **without** the source token (confirmed by the in-code comment
at `server.js` and audit 06 ST-7), and the TV cannot be redeployed while it is off.
Requiring the token now would silently drop all diagnostics from both un-updatable
clients (429/403 swallowed by their retry/backoff). Audit 06 explicitly marks ST-7
as **blocked on ST-1** ("Once ST-1's per-device tokens exist and clients are
updated, gate `/api/logs`... Until then, the existing caps are the right
mitigation"), and the brief's DO-NOT keeps ST-1 (the TV-redeploy-coupled token
rotation) out of scope. The existing per-IP rate limit (30/min) + 64 MB/day
accepted-byte cap + 2 MB body cap + shape validation/redaction remain the correct
interim mitigation. Revisit together with the ST-1 per-device-token migration.

## REVERTED / DEFERRED: ST-8 (desktop token provisioning required)

The attempted ST-8 change was reverted before the canonical 0.7.0 line because
the desktop browser does not yet have a safe token-provisioning channel. The
current source-root administration contract therefore retains its loopback-only
desktop allowance. Remote callers still require the injected source token.
Removing that allowance is deferred until the desktop UI can authenticate
without embedding a credential in public assets.

## Notes
- Fresh worktree needed `npm install` (ws) before the suite would run; baseline green.
- Out of scope per brief: ST-1 (token literal rotation — needs TV redeploy),
  restarting the live systemd server, touching other repos.
