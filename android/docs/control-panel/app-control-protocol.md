# BeanHouse — App-Level Control Plane Protocol (phone → BeanHouseTV)

**Scope:** the APP control plane. This drives BeanHouseTV's *own* UI and playback
(D-pad focus, the avplay player, menus, tracks, screens) over the **existing
WebSocket signaling room** that the phone and TV already share. It is the sibling
of, and strictly disjoint from, `tv-control-protocol.md` (TV-level
power / volume / input / app-launch over the Samsung remote WebSocket + REST).

- TV-level (that doc): "turn the panel on", "master volume up", "launch BeanHouseTV". Samsung transports.
- App-level (this doc): "move focus right", "pause", "seek to 12:30", "open this movie", "show the Library screen". BeanHouse WS room.

**Verified against, this session (2026-07-16):**
- Server / relay: `beanhouse-sender/server.js` (WS room model, `wss` at `path:'/ws'`, port `8787`, `maxPayload 1MB`).
- TV client: `beanhouse-tv/js/app.js` (app `0.6.1`, Samsung Tizen, `webapis.avplay`). `connectSignal` L549, keydown L733, `handlePlayerKey` L716, `focusMove` L714, `navigationRegion` L705, `render` L254, player fns L661–L696, queue L76–L121, `navigationSnapshot` L711.
- Phone client: `beanhouse-android/src/com/beanhouse/sender/SignalClient.java` (RFC6455 transport) + `TransferService.java` (app protocol: register L385, `onMessage` L386, `advertiseSource` L419).

---

## 0. TL;DR — the design in one screen

1. **Reuse the room verbatim.** The server already routes sender→TV, TV→one-sender
   (by `connectionId`), and TV→all-senders (fan-out). No new transport, no new
   socket, no pairing change. Code is still `"DIRECT"`.
2. **Four new message types**, modeled 1:1 on the existing
   `navigation-audit-request` / `navigation-audit-result` pair (which is *already*
   a phone→TV command channel with a `requestId` and a routed reply):
   - `app-command` (phone→TV) — one command, carries a client `cid`.
   - `app-ack` (TV→phone) — per-`cid` lifecycle: `received` → `applied` | `failed` | `ignored` | `unsupported`.
   - `app-telemetry` (TV→all phones) — the live mirror (now-playing, screen, av-state, queue, health).
   - `app-hello` (TV→all phones) — capabilities + protocol/app version, for feature detection.
3. **Server change is ~20 lines**: one new `if` block that routes those four types.
   It does **not** whitelist command names (unlike the audit block) so new commands
   never require a server bump.
4. **TV dispatch adds no logic.** Every command maps onto an **existing** function.
   D-pad/back/enter go through a tiny `remoteKey(keyCode)` extracted from the current
   keydown handler, so the phone drives the *exact same* code path as the physical
   remote. Transport → the player fns. Open → `playMedia`. Screens → `render`.
5. **Honest capability gating.** `set-audio-preset` and subtitle **size** **do not
   exist** in `app.js 0.6.1` (only avplay audio-*track* selection and subtitle
   on/off/external/embedded + delay/sync do). They are advertised `false` in
   `app-hello`; the panel hides them until the TV advertises `true`. Insertion
   points for adding them are given in §5.6.
6. **Feature detection is a single gate:** the panel enables app-remote **iff it
   receives `app-hello`**. An old server drops the frame; an old TV never sends it.
   Either way → no `app-hello` → panel disables app-remote and shows "update the TV app".

---

## 1. Existing room model (what we build on)

From `server.js`:

```
peers: Map<code, room>
room = { tv: <socket|null>, senders: Set<socket>, transfers: Map, signalSender }
```

- Registration (`L863`): `{type:'register', role, code}`. `code` must match
  `/^[A-Z0-9]{6}$/` (`validCode`, L820); `role ∈ {tv, sender}`. Both clients send
  `code:"DIRECT"` (TV `app.js` L556; phone `TransferService` L385). **A new TV
  registration replaces the old** (`L871`, closes 4001). Multiple senders coexist.
- `send(socket,payload)` L822 / `sendMany(sockets,payload)` L823 are the only emit
  primitives. `isRoomMember` L824 guards every post-register message.
- Presence is **server-synthesized**: `peer-ready` / `peer-left` (L875, L832, L840).
  These frames carry only `{type, role, …}` — **the server strips any client fields**,
  which is why the phone's current `receiverPreflightCapable` sniff off `peer-ready`
  (`TransferService` L390) is effectively dead. **Do not** put capabilities on
  `peer-ready`; use `app-hello` (§6).
- Heartbeat: server pings every 30 s and `terminate()`s a dead socket (L961). Phone
  pings every 20 s (`SignalClient` L21). WS delivery is **ordered and reliable** per
  socket — the protocol relies on this for command ordering (§8).

### 1.1 Addressing already supported (no server work needed for these)

| Direction | Existing precedent | Used by |
|---|---|---|
| sender → TV | `signal` (L886 `target=room.tv`), `navigation-audit-request` (L942) | `app-command` |
| TV → one specific sender (by id) | `navigation-audit-result` (L946, `targetConnectionId`) | `app-ack` |
| TV → all senders (fan-out) | `source-request` reply (L920 `sendMany(room.senders,…)`) | `app-telemetry`, `app-hello` |

Every routing shape the app control plane needs already exists in the room. The new
server block is pure plumbing, not new capability.

### 1.2 Auth / trust model

WS `register` validates **only** code-format + role; the HTTP `sourceToken`
(`server.js` L160) is **not** checked on the socket. Room `"DIRECT"` is therefore
open to anyone who can reach `ws://<host>:8787/ws` — i.e. the LAN / tailnet
boundary is the security boundary, identical to today's signaling and file
transfers. App-commands inherit exactly this trust level. `open` commands that
reference `/media` URLs still carry `sourceToken` inside the URL (unchanged).
**Future hardening (out of scope, noted only):** accept an optional
`token` on `register` and compare to `sourceToken`; gate `app-command` on it. Not
required for parity with the current system.

---

## 2. Message catalog (JSON schemas)

All frames are JSON text, one WebSocket message each, `< 1 MB` (`maxPayload`).
`ts` is client epoch-ms (informational; never used for ordering). All new types
are additive — every existing type (`signal`, `source-info`, `transfer-*`,
`prepare-status`, `navigation-audit-*`, `diagnostic`) is untouched.

### 2.1 `app-command` — phone → TV

```jsonc
{
  "type": "app-command",
  "cid": "3f2a1c-0007",        // REQUIRED. client-unique command id (idempotency key). string, 8..128 chars.
  "name": "transport",         // REQUIRED. command family (see §3). server does NOT validate this.
  "args": { "action": "toggle" }, // command-specific object (may be omitted for arg-less commands)
  "ts": 1752686400123          // optional client clock, ms
}
```

The server injects `senderConnectionId` (the phone's `socket.connectionId`) before
delivering to the TV, exactly as it does for `navigation-audit-request` (L948), so
the TV knows which phone to `app-ack`.

### 2.2 `app-ack` — TV → phone (routed to the commanding phone)

```jsonc
{
  "type": "app-ack",
  "cid": "3f2a1c-0007",             // echoes the command's cid
  "targetConnectionId": "ab12cd3",  // REQUIRED for routing. = the command's senderConnectionId
  "phase": "applied",               // received | applied | failed | ignored | unsupported
  "code": null,                     // machine reason on failed/ignored/unsupported (see §8.3)
  "message": null,                  // optional human string
  "result": { "positionMs": 750000 } // optional, command-specific echo of the resulting state
}
```

**Phase semantics** (this is the "real state, not optimistic guess" contract):

| phase | meaning | when |
|---|---|---|
| `received` | TV parsed & accepted the frame (== "delivered") | immediately on receipt, before dispatch |
| `applied` | the mapped function ran and succeeded | after dispatch |
| `failed` | function threw / avplay error | after dispatch |
| `ignored` | guard rejected it (no focusable, not playing, bad arg) | before/at dispatch |
| `unsupported` | command/capability not implemented on this TV build | at dispatch |

A command yields **exactly one** terminal phase (`applied`/`failed`/`ignored`/`unsupported`)
after its single `received`. (Note: `received` corresponds to the caller's "delivered".)

### 2.3 `app-telemetry` — TV → all phones (fan-out)

```jsonc
{
  "type": "app-telemetry",
  "channel": "now-playing",   // now-playing | screen | av-state | queue | health
  "seq": 412,                 // monotonic per-channel counter (gap/stale detection)
  "ts": 1752686400123,
  "data": { /* channel-specific, see §4 */ }
}
```

Broadcast via `sendMany(room.senders,…)` so every paired phone mirrors the same TV.
Panels treat telemetry as **last-writer-wins state**: drop any frame whose `seq` is
≤ the last seen for that channel.

### 2.4 `app-hello` — TV → all phones (capabilities / version)

```jsonc
{
  "type": "app-hello",
  "protocol": { "name": "beanhouse-app-remote", "version": 1, "min": 1 },
  "app": { "name": "BeanHouseTV", "version": "0.6.1" },
  "capabilities": {
    "dpad": true, "transport": true, "seekTo": true, "open": true,
    "queue": true, "navigate": true, "scroll": true,
    "audioTracks": true, "subtitleOnOff": true, "subtitleDelay": true,
    "subtitleSize": false, "audioPreset": false,
    "telemetry": ["now-playing", "screen", "av-state", "queue", "health"]
  },
  "keymap": { "back": 10009, "enter": 13, "up": 38, "down": 40, "left": 37, "right": 39 }
}
```

Sent by the TV: (a) right after `connectSignal` registers, and (b) again on **every**
`peer-ready` with `role:'sender'` (so a phone that joins later still gets it). `min`
is the lowest protocol version the TV will interpret; a panel newer than the TV must
downshift to `min`.

### 2.5 `error` (existing) — unchanged

The server only emits `error` for specific malformed known-types. **Unknown types
fall through the if-chain and are silently dropped** on both server and TV (no
`error`). This is what makes the new types forward/backward safe (§7).

---

## 3. Command families & `args` schemas (`app-command.name`)

| `name` | `args` | Maps to (TV) — §5 |
|---|---|---|
| `dpad` | `{ "key": "up\|down\|left\|right\|enter\|back\|home" }` | `remoteKey()` / `render('home')` |
| `transport` | `{ "action": "play\|pause\|toggle\|stop\|next\|prev" }` | player fns |
| `seek` | `{ "deltaMs": -10000 }` | `previewSeek`+`commitSeek` |
| `seek-to` | `{ "positionMs": 750000 }` | `seekToMs` (new thin wrapper, §5.3) |
| `open` | one of the three shapes below | `playMedia` |
| `set-audio-preset` | `{ "trackIndex": 1 }` *(preset alias; see §5.6)* | `setSelectTrack('AUDIO',…)` **cap-gated** |
| `set-subtitle` | `{ "mode": "off\|embedded\|external", "index": 0, "delayMs": 0, "sizePct": 100 }` | subtitle setters **partly cap-gated** |
| `navigate-to-screen` | `{ "route": "home\|library\|sources\|settings\|queue\|transfers\|devices\|storage" }` | `render(route)` |
| `scroll` | `{ "dir": "up\|down\|left\|right", "repeat": 3 }` | repeated `remoteKey()` |

`open` `args` (mirrors the TV's QueueRef, `app.js` L75):
```jsonc
// remote item served by another sender's catalog
{ "kind": "remote", "mediaKey": "…", "name": "Movie.mkv", "remoteUrl": "http://192.0.2.166:8790/media?…&token=…", "thumbnail": "…", "externalSubtitles": [ … ] }
// local library item already on the TV
{ "kind": "local", "mediaKey": "…", "path": "videos/Movie.mkv", "name": "Movie.mkv" }
// library/source path to resolve on the TV
{ "kind": "path", "sourceId": "src-…", "sourcePath": "Movies/Movie.mkv" }
```

---

## 4. Telemetry model (`app-telemetry.data` by channel)

Panels never poll; the TV pushes. Cadence below reuses the TV's existing
throttle discipline (`signalStatusFor` 2 s log-gate L541, `updatePlayerUi` 500 ms
timer L661, `suppressDuplicateLog` 2 s L95).

### 4.1 `now-playing`
```jsonc
{ "state": "playing",            // playing | paused | buffering | idle
  "item": { "mediaKey": "…", "name": "Movie.mkv", "kind": "remote", "thumbnail": "…" },
  "positionMs": 748000, "durationMs": 5400000,
  "speed": 1, "repeatMode": "off" }        // speed ∈ [1,2,4]; repeatMode off|all|one
```
**Cadence:** event-driven on any state transition (play/pause/buffer/seek-commit/
stop) **immediately**; plus a throttled `positionMs` tick **~1 Hz while playing**
— emitted from the existing 500 ms `updatePlayerUi` loop, gated to fire only when
`Date.now()-lastPosEmit >= 900` (same shape as the L541 progress gate). No position
frames while `paused`/`idle` (state frame already carried the last position).

### 4.2 `screen`
```jsonc
{ "route": "library", "modalOpen": false, "title": "Library", "focusControlId": "card-12" }
```
**Cadence:** event-driven on `render()` (L254) and on focus change from `focusMove`
(L714), debounced 150 ms (focus can move fast under key-repeat). Derived from
`navigationSnapshot()` (L711) which already captures `route`, `playing`, `modalOpen`,
`title`, and the active control.

### 4.3 `av-state`
```jsonc
{ "audio": { "index": 1, "lang": "eng", "label": "English 5.1" },
  "subtitle": { "mode": "external", "index": 0, "lang": "eng", "delayMs": 0, "sizePct": null } }
```
**Cadence:** event-driven whenever an audio/subtitle setter runs
(`setSelectTrack`, `silenceInitialSubtitles` L655, `selectExternalSubtitle` L641,
`applyExternalSubtitleDelay`). `sizePct` is `null` until the TV implements sizing.

### 4.4 `queue`
```jsonc
{ "length": 4, "currentIndex": 1,
  "current": { "mediaKey": "…", "name": "Movie.mkv" },
  "next": { "name": "Next.mkv" } }
```
**Cadence:** event-driven on any `playbackQueue` mutation (`queueSetCurrent` L79,
`queueAdvance` L86, `queueComplete` L87, `queuePrevious`, `persistPlaybackQueue` L121).

### 4.5 `health`
```jsonc
{ "tvConnected": true, "appVersion": "0.6.1", "protocol": 1, "avplayState": "PLAYING", "uptimeMs": 918000 }
```
**Cadence:** on connect (right after `app-hello`) and every **10 s** as a heartbeat.
Doubles as the phone's proof the TV is alive independent of command traffic.

---

## 5. TV-side dispatch map (command → existing function, no duplicated logic)

All handling is added inside the TV's `socket.onmessage` if-chain (`app.js` L559).
Add one branch: `else if(msg.type==='app-command'){ dispatchAppCommand(msg); }`.

### 5.0 The one refactor that avoids all duplication

The current keydown listener (L733) inlines the "if playing → `handlePlayerKey`
else → `focusMove`/back-logic" decision. **Extract its body** into:

```js
function remoteKey(keyCode){                 // <- pull this out of the L733 listener
  if(playing){ handlePlayerKey({keyCode:keyCode, preventDefault:function(){}}); return; }
  if(keyCode===37) focusMove('left');
  else if(keyCode===38) focusMove('up');
  else if(keyCode===39) focusMove('right');
  else if(keyCode===40) focusMove('down');
  else if(keyCode===10009) handleBack();     // the existing back cascade from L733
  else if(keyCode===13 || keyCode===29443){  // Enter/Select: native activation
    if(document.activeElement && document.activeElement.click) document.activeElement.click();
  }
}
```

The real DOM `keydown` listener now calls `remoteKey(event.keyCode)`, and so does the
phone dispatcher. **The phone drives the identical path as the physical remote** —
including `handlePlayerKey`'s seek/zone logic and the back cascade (close modal →
details-back → sources-back → home → confirm-exit). No behavior is re-implemented.

### 5.1 `dpad`
```js
{ up:38, down:40, left:37, right:39, enter:13, back:10009 }[args.key]  → remoteKey(code)
args.key==='home'  → render('home'); document.querySelector('[data-route="home"]').focus();
```
**Guards:** if `!playing` and `focusCandidates()` is empty → `ignored/no-focus`. Do
**not** apply the physical remote's `repeatedRemoteKey` debounce to programmatic
commands — the phone already rate-limits itself and each `cid` is discrete.

### 5.2 `transport`
```js
toggle → togglePlayback()            // L689
play   → setPlayback(true)           // L688
pause  → setPlayback(false)
stop   → stopPlayback(false)         // L684
next   → playAdjacentQueue('next')     // L687
prev   → playAdjacentQueue('previous')
```
**Guard:** all except `next`/`prev` require `playing===true`, else `ignored/not-playing`.
`next`/`prev` require a non-empty `playbackQueue`, else `ignored/empty-queue`.

### 5.3 `seek` / `seek-to`
```js
seek     → previewSeek(args.deltaMs); // L691 (debounces commitSeek 280ms) — reuse as-is
seek-to  → seekToMs(args.positionMs); // NEW 3-line wrapper reusing commitSeek's path:
```
```js
function seekToMs(ms){                          // thin wrapper — no new seek logic
  scrubTarget = Math.max(0, Math.min(ms, (playerItem.duration||0) - 1000));
  updatePlayerUi();                             // reflect scrub immediately
  clearTimeout(seekTimer); seekTimer = setTimeout(commitSeek, 0); // same commit as manual scrub
}
```
**Guard:** `playing` required. Coalescing: repeated `seek-to` supersede (last wins);
the 280 ms `commitSeek` debounce already collapses bursts. `result.positionMs` in the
`applied` ack echoes the committed target.

### 5.4 `open`
```js
open → playMedia(buildItemFromArgs(args), /*preserveContext*/ false, /*fromQueue*/ false); // L668
```
`buildItemFromArgs` assembles the same object `playMedia` already accepts:
`kind:'remote'` → set `remoteUrl`; `kind:'local'` → `path`; `kind:'path'` →
`sourceId`+`sourcePath` (resolved by the TV's existing `resolveFile` path inside
`playMedia`). No new player entry point. **Guard:** unknown/unresolvable item →
`failed/media-unavailable` (reuses `playMedia`'s existing availability guard).

### 5.5 `navigate-to-screen` / `scroll`
```js
navigate-to-screen → (route ∈ render's route set) ? render(route) : ack ignored/bad-arg   // L254
scroll             → for(i<repeat) remoteKey({up:38,down:40,left:37,right:39}[dir]);
```
**Guard:** `navigate-to-screen` while `playing` → `ignored/busy-playing` (don't yank
the player out from under avplay); the panel should `transport:stop` first if intended.

### 5.6 `set-audio-preset` / `set-subtitle` — capability-gated (honesty note)

**Reality in `app.js 0.6.1`:** there is **no** audio-preset / EQ feature and **no**
subtitle-size setter. What exists:
- Audio = **track selection**: `setSelectTrack('AUDIO', index)` via `openTrackMenu('audio')` (L696), `selectInitialAudioTrack` (L653).
- Subtitle **on/off/select**: `silenceInitialSubtitles` (L655 = off, `setSilentSubtitle(true)`), `selectExternalSubtitle(index,source)` (L641 = external on), embedded via `textTrackPos`, and **delay/sync** via `applyExternalSubtitleDelay` (`data-subtitle-sync`).

Therefore:
```js
set-audio-preset {trackIndex} → capabilities.audioPreset ? <preset setter> : webapis.avplay.setSelectTrack('AUDIO', trackIndex)
                                (advertise audioPreset:false today → panel shows "Audio track", not "Preset")
set-subtitle {mode:'off'}      → silenceInitialSubtitles('remote')          // L655
set-subtitle {mode:'external', index} → selectExternalSubtitle(index,'remote') // L641
set-subtitle {mode:'embedded', index} → textTrackPos=index; setSilentSubtitle(false); setSelectTrack('TEXT', index)
set-subtitle {delayMs}         → applyExternalSubtitleDelay(delayMs)         // existing sync
set-subtitle {sizePct}         → capabilities.subtitleSize ? applySubtitleSize(sizePct) : ack unsupported/subtitle-size-unimplemented
```
**To add real sizing/presets later:** the insertion point is `activatePlayerControl`
(L608) + a new `data-player-setting`, mirroring `cyclePlaybackSpeed`/`cycleDisplayMode`
(L606). When you ship it, flip the `app-hello` capability to `true` and emit `sizePct`
in `av-state`. The panel lights up automatically — no protocol change.

### 5.7 Idempotency & guard summary (TV)

- Keep an **LRU of seen `cid`s** (256 entries, 90 s TTL). A duplicate `cid` → **re-send
  the cached terminal ack, do not re-execute** (protects against phone retransmits).
- Global guards → terminal phases: no focusable → `ignored/no-focus`; transport while
  not playing → `ignored/not-playing`; unknown command `name` → `unsupported/unknown-command`;
  bad/missing `args` → `ignored/bad-arg`; capability off → `unsupported/<feature>`.
- Emit `received` **before** running the guard so the panel always sees delivery even
  when the command is ultimately ignored.

---

## 6. Capabilities, versioning, feature detection

- **Single enable gate:** the panel enables the app-remote UI **iff it has received a
  valid `app-hello`** for the current TV session. Rationale (§7): only a *new server*
  routes `app-hello`, and only a *new TV* sends it — so its presence proves the whole
  path is capable. Absence (old server **or** old TV) → disable + "Update the TV app".
- **Per-control gating:** each button/toggle is enabled by its `capabilities.*` flag.
  `audioPreset:false` and `subtitleSize:false` today → those controls are hidden.
- **Version negotiation:** panel uses `min(panelProtocol, hello.protocol.version)` and
  refuses if `panelProtocol < hello.protocol.min`. `protocol.version` starts at `1`.
- **Timing:** if the phone sees `peer-ready {role:'tv'}` but no `app-hello` within
  **2 s**, treat the TV as legacy (protocol 0) and keep app-remote disabled. On a fresh
  `peer-ready {role:'sender'}` the TV re-broadcasts `app-hello`, so reconnects re-arm.

---

## 7. Compatibility & graceful degradation (why this is safe)

Both dispatchers are **flat, independent `if (type===…)` chains with no final `else`**
(server L863–L955; TV L559–L572). Consequences, all desirable:

- **Old TV, new phone:** phone sends `app-command`; the TV's if-chain matches nothing →
  frame silently dropped, no `error`. Phone sees no `app-hello` → app-remote already
  disabled, so it never sends commands in the first place. Clean.
- **Old server, new TV+phone:** server's if-chain matches none of `app-*` → dropped, no
  `error`, nothing routed. Phone gets no `app-hello` → disabled. Clean.
- **New everywhere:** works.
- **No new failure mode for existing traffic:** `signal`, `transfer-*`, `source-*`,
  `prepare-status`, `navigation-audit-*` branches are untouched and still independent.

The one caveat this exploits: because the server has no `else`/reject for unknown types,
adding the app-* block must be careful to `return` (or be a self-contained `if`) so it
doesn't fall through into unrelated branches — see the server diff (§9).

---

## 8. Failure, latency, ordering, idempotency

### 8.1 What the panel shows
| Condition | Panel state |
|---|---|
| no `peer-ready{tv}` / after `peer-left{tv}` | **TV offline** — app-remote disabled |
| `peer-ready{tv}` but no `app-hello` ≤2 s | **TV app too old** — disabled + upgrade hint |
| command sent, no `received` ack ≤600 ms | **Sending…** (spinner) |
| still no `received` ≤2 s | **TV not responding** (slow) — offer retry |
| `received` but no terminal ≤3 s | **Applying…** |
| `failed`/`ignored`/`unsupported` | revert optimistic control, show `code` reason |
| telemetry arrives | **authoritative** — UI snaps to real state from telemetry, not the guess |

Key rule: acks tell the panel a command's **fate**; telemetry tells it the resulting
**state**. The panel shows real state from telemetry and only uses acks to
resolve pending/spinner UI. This is the "real state not optimistic guess" requirement.

### 8.2 Ordering & idempotency
- WS is ordered per socket → commands apply in send order. The panel **does not**
  reorder or attach sequence numbers to commands; it relies on the socket.
- The phone assigns a unique `cid` per command and may **retransmit** the same `cid`
  after a 600 ms `received` timeout (once). The TV's `cid` LRU (§5.7) dedupes, so a
  retransmit is safe and idempotent.
- Coalescable commands (`seek-to`, `scroll`, `set-subtitle sizePct`) are last-writer-
  wins; the panel supersedes an in-flight `cid` by issuing a new one and dropping the
  old pending entry.

### 8.3 Ack `code` vocabulary (machine reasons)
`no-focus`, `not-playing`, `empty-queue`, `bad-arg`, `busy-playing`,
`media-unavailable`, `unknown-command`, `subtitle-size-unimplemented`,
`audio-preset-unimplemented`, `avplay-error`, `internal`.

---

## 9. Server changes (minimal — the full diff)

Insert **one** block in `server.js`, after the `navigation-audit` block (~L952) and
before `diagnostic`. It does not whitelist `name`, so new commands never touch the
server. It mirrors `navigation-audit` routing exactly.

```js
// App-level control plane (app-control-protocol.md). Mirrors navigation-audit routing.
if (message.type === 'app-command') {                 // phone -> TV
  const cid = String(message.cid || '').slice(0, 128);
  let rejected = !cid || socket.role !== 'sender' || typeof message.name !== 'string';
  const envelope = { type:'app-command', cid, name:message.name, args:message.args,
                     senderConnectionId: socket.connectionId, ts: message.ts };
  const delivered = !rejected && send(room.tv, envelope);
  eventLog(delivered?'INFO':'WARN','appcontrol','app_command_routed',
    {role:socket.role,connectionId:socket.connectionId,cid,name:message.name,rejected,delivered});
  if (rejected) send(socket, { type:'error', message:'Invalid app-command' });
  return;
}
if (message.type === 'app-ack') {                     // TV -> one phone
  const target = socket.role==='tv' &&
    Array.from(room.senders).find(s => s.connectionId === String(message.targetConnectionId||''));
  const delivered = !!target && send(target, message);
  if (!delivered) eventLog('WARN','appcontrol','app_ack_undelivered',
    {cid:message.cid,targetConnectionId:message.targetConnectionId});
  return;
}
if ((message.type === 'app-telemetry' || message.type === 'app-hello') && socket.role === 'tv') {
  sendMany(room.senders, message);                    // TV -> all phones
  return;
}
```

Notes:
- `room` and membership are already validated above (L879–L881). No new state, no new
  Map, no auth change. `app-hello` re-broadcast on sender join is a **TV** behavior, but
  the server can optionally also replay the last `app-hello` to a newly-registered
  sender — not required, since the TV already re-emits on `peer-ready` (§6).
- The `return`s matter (§7): they prevent fall-through into later independent `if`s.

---

## 10. Phone (Android) changes

In `TransferService.onMessage` (L386) add inbound branches; add an outbound builder
reusing `signal.send(...)` (`SignalClient.java` L64) on the same `ws://host:8787/ws`.

- **Send:** `sendAppCommand(name, argsJson)` → builds `{"type":"app-command","cid":…,"name":…,"args":…}`
  with `cid = installId + "-" + counter`; tracks pending by `cid`; 600 ms `received`
  timeout → one retransmit; peer-left → fail all pending `tv-unreachable`.
- **Receive:** handle `app-ack` (resolve pending `cid`, drive spinner/error UI),
  `app-telemetry` (update the mirror model per `channel`, drop stale `seq`), `app-hello`
  (record capabilities/version, flip the app-remote enable gate).
- **UI listener:** extend `TransferService.Listener` (L66) with
  `onRemoteState(TelemetrySnapshot)` and `onRemoteAck(cid, phase, code)` (both posted on
  the main `handler`, same discipline as `onStatus`/`onConnection`).
- Presence already handled: `peer-ready`/`peer-left` (L390/L392) drive `tvConnected`;
  the app-remote gate additionally requires a received `app-hello`.

---

## 11. Golden fixtures for cross-repo contract tests

One shared corpus of exact JSON bytes, checked into all three repos (suggested:
`beanhouse-android/docs/control-panel/fixtures/`), so server routing, TV dispatch, and
phone parsing test against identical frames. Each fixture is `{ name, direction, frame,
expect }`.

**Handshake / capabilities**
1. `register-tv.json` — TV `{type:register,role:tv,code:DIRECT}` → expect `registered`.
2. `register-sender.json` — phone register → expect `registered`.
3. `hello-modern.json` — full `app-hello` (all caps, `subtitleSize:false`,`audioPreset:false`).
4. `hello-future.json` — `app-hello` with `subtitleSize:true, audioPreset:true, protocol.version:2` (forward-compat parse).
5. `no-hello-legacy.json` — scenario: `peer-ready{tv}` with **no** hello → panel stays disabled.

**Commands + ack lifecycle** (each = command frame + expected `received` then terminal)
6. `cmd-dpad-right.json` → `remoteKey(39)` → `applied`.
7. `cmd-dpad-enter.json` → activeElement.click → `applied`.
8. `cmd-dpad-back.json` → back cascade → `applied`.
9. `cmd-dpad-home.json` → `render('home')` → `applied`.
10. `cmd-transport-toggle.json` (playing) → `togglePlayback` → `applied`.
11. `cmd-transport-pause-not-playing.json` → `ignored/not-playing`.
12. `cmd-transport-next-empty-queue.json` → `ignored/empty-queue`.
13. `cmd-seek-delta.json` → `previewSeek(-10000)` → `applied`.
14. `cmd-seek-to.json` → `seekToMs(750000)` → `applied` + `result.positionMs`.
15. `cmd-open-remote.json` → `playMedia(remote item)` → `applied`.
16. `cmd-open-path-missing.json` → `failed/media-unavailable`.
17. `cmd-navigate-library.json` → `render('library')` → `applied`.
18. `cmd-navigate-while-playing.json` → `ignored/busy-playing`.
19. `cmd-set-subtitle-off.json` → `silenceInitialSubtitles` → `applied`.
20. `cmd-set-subtitle-external.json` → `selectExternalSubtitle` → `applied`.
21. `cmd-set-subtitle-size.json` → `unsupported/subtitle-size-unimplemented` (cap false).
22. `cmd-set-audio-preset.json` → maps to `setSelectTrack('AUDIO',1)` → `applied`.
23. `cmd-unknown-name.json` → `unsupported/unknown-command`.
24. `cmd-bad-args.json` → `ignored/bad-arg`.

**Idempotency / ordering / failure**
25. `cmd-dup-cid.json` — same `cid` twice → **one** execution, **two** identical acks (cached replay).
26. `cmd-retransmit-after-timeout.json` — resend after 600 ms → deduped.
27. `seek-to-coalesce.json` — three `seek-to` in <280 ms → one `commitSeek`, last target wins.
28. `command-after-peer-left.json` — pending command when TV drops → phone-side `tv-unreachable` fail.

**Telemetry**
29. `tel-now-playing-playing.json`, 30. `tel-now-playing-paused.json`, 31. `tel-now-playing-buffering.json`, 32. `tel-now-playing-idle.json`.
33. `tel-position-tick.json` — 1 Hz position while playing (assert ≥900 ms spacing).
34. `tel-screen.json` — route/modal/title from `navigationSnapshot`.
35. `tel-av-state.json` — audio+subtitle (external, delay 0, size null).
36. `tel-queue.json` — length/currentIndex/current/next.
37. `tel-health.json` — connect + 10 s heartbeat shape.
38. `tel-stale-seq.json` — out-of-order `seq` → panel drops it.

**Server routing (unit against `server.js`)**
39. `route-app-command-to-tv.json` — injects `senderConnectionId`.
40. `route-app-ack-to-sender.json` — routes by `targetConnectionId`; 41. `route-app-ack-unknown-target.json` → undelivered (logged, no crash).
42. `route-telemetry-fanout.json` — reaches **all** senders (2-sender room).
43. `route-appcmd-from-tv-rejected.json` — `app-command` sent by role `tv` → `error`.
44. `route-old-server-drops.json` — assert no `error`, no delivery (legacy server).

---

## 12. Cross-references
- TV-level power/volume/input/launch: `tv-control-protocol.md` (Samsung transports; disjoint).
- Android WS transport & app dispatch: `android-architecture.md`, `SignalClient.java`, `TransferService.java`.
- Panel visuals: `visual-design.md`.
