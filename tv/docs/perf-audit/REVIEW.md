# Adversarial review of the TV-perf overhaul (all three repos, 2026-07-16)

Scope: beamtv 2a97be4..HEAD, beamtv-sender bbdc371..HEAD, beamtv-android 59da849..HEAD.
Reviewer pass 1 ran without shell access (source-level review of HEAD); a focused
pass 2 with full git tooling covered the three areas pass 1 could not reach
(incremental-hash resume boundary, queued-scrub-after-close, thumbnail ETag).

## Counts (pass 1)
- Critical: 0
- Important: 1 (fixed, see below)
- Minor: 0

## Important (fixed post-review)

**Android: unpromoted silent background transfer.** When `startForeground()` is
rejected while the app is backgrounded (Android 12+ FGS restriction),
`TransferService` latched `foregroundPromotionBlocked` and kept transferring with
no user-visible notification, indefinitely — the latch cleared only on the next
app foreground. Fix: bounded promotion retries; if promotion still fails while
transfer/serving is active, the work is paused into the existing deferred-state
machinery with a "reopen the app to continue" surface.

## Verified clean (pass 1, high confidence)
- TV/sender `prepare-status` contract: field names and fallback/recovery logic
  match; no deadlock path found (poll re-arms on stale push, visibility resume,
  and old-sender absence).
- Diagnostics batching: ERROR persists immediately; pagehide/orderlyShutdown
  flush the dirty flag; 2000→500 ring migration keeps the newest entries.
- Sender log-stream rotation: reopen path revalidates by inode across the single
  await boundary; no write-after-rename race constructed.
- Notification 43 idle-grace vs rapid bursts: pending hide task cancelled on new
  serve; no wrongful dismissal.
- Audio-copy gate requires classifier proof AND codec whitelist.

## Pass 2 (focused verification, full git tooling)

- **Incremental SHA-256 resume boundary: CONFIRMED CORRECT.** Resume offset is
  hard-verified against actual file size (mismatch → clean restart); ordered
  reliable WebRTC channel rules out reorder/dup; write failures destroy the
  poisoned hasher with the session; 12-case node harness incl. one-byte
  boundary crossings all green.
- **Thumbnail/static ETag: CONFIRMED CORRECT** (strong quoted validator, RFC
  9110 If-None-Match list handling; staleness bounded by the same cacheKey the
  200 path already used).
- **Diff scan: clean** — no ERROR-path persists or watchdogs removed; hot-path
  logs were converted to gated logHotPath, not deleted.

### Bugs found by pass 2 (both fixed)
1. **TV: stale scrub state survives playback failure** — `cleanupFailedPlayback`
   didn't reset `scrubTarget`/`scrubWasPlaying`; after a mid-scrub failure +
   Retry, controls never auto-hid, resume checkpoints stalled, and the first
   arrow press committed a seek from the dead session into the new player.
   Fixed: reset in cleanupFailedPlayback (beamtv 707eb27).
2. **Sender: availability TTL cache made the Refresh button lie** — after
   removing a shared folder, `/api/source-roots` served the cached
   `available:true` for up to 3s; `test/browser-ui.js` genuinely failed at
   HEAD. Fixed: the explicit listing probes fresh, hot paths keep the cache
   (beamtv-sender 88ff283).

Minor accepted risks (documented, not fixed): brief `beginFile` re-entrancy
window during the async prefix hash (same transfer id, digest unaffected);
pending seek commit can fire into a suspended (same-session) player, try/caught.
