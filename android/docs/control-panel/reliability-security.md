# Control panel — reliability, latency, and security contract

Scope: the phone control panel (BeanHouse Android) driving a Samsung QLED + the
BeanHouse TV (Tizen) app, over LAN and tailscale (100.x). Two control planes:

- **App-level** — phone -> sender WS (`8787 /ws`) -> TV app. Reuses the shipped
  `SignalClient` transport, `ReconnectBackoff`, and the `transferId`+`transfer-ack`
  command model.
- **TV-level** — phone -> TV directly, Samsung remote WS API (`ws:8001` token-pair
  handshake / `wss:8002` paired) + Wake-on-LAN UDP magic packet.

The remote is judged on two axes and both must hold: it FEELS INSTANT
(<~100 ms perceived), and it is NEVER stuck or lying about state.

### Honest starting point (what exists vs what is new)

Grounded in the current source, not aspiration:

- **App-level playback/dpad/volume/launch vocabulary does not exist yet.** The
  sender relay (`server.js`) routes `signal`, transfer-lifecycle, `source-info`,
  and `navigation-audit-*` only. The TV app (`js/app.js`) handles exactly those
  inbound types; the only "remote control" surface is `navigation-audit-request`
  with sub-commands `reset-home | ambient-reset | ambient-next | ambient-pause |
  ambient-resume`. Media transport (play/pause/seek/volume) is driven **on the TV
  by physical remote keys** (`tizen.tvinputdevice`, keyCodes in `handlePlayerKey`),
  not by relayed phone commands. Any play/pause/dpad/volume/launch over the relay
  is **new protocol** this contract specifies.
- **Samsung remote WS API exists only offline.** It lives in
  `beanhouse-sender/tools/tv-navigation-audit.js` (a Node audit driver), not on
  the phone: `wss://<tv>:8002/api/v2/channels/samsung.remote.control?name=<b64>&token=…`,
  `rejectUnauthorized:false`, token minted from the `ms.channel.connect` event and
  saved to `.samsung-remote-token` (mode `0600`), keys `/^KEY_[A-Z0-9_]+$/` sent as
  `{method:'ms.remote.control',params:{Cmd:'Click',DataOfCmd:KEY,Option:'false',
  TypeOfRemote:'SendRemoteKey'}}`. The phone TV-level plane must **port this into
  Android** (OkHttp WS to `8001/8002`, token in encrypted storage).
- **No Wake-on-LAN primitive exists anywhere.** No `DatagramSocket` broadcast, no
  `MulticastLock`. The magic-packet sender is new.
- **No live now-playing telemetry** flows TV -> phone today. The TV pushes
  `transfer-status` (transfer progress) and answers `navigation-audit-result`
  (pull snapshot: `{route, playing, modalOpen, viewport, focus, controls[]}`).
  A now-playing mirror is new and must be designed staleness-aware from day one.

Reusable substrate (shipped, load-bearing constants):

| Component | Fact |
|---|---|
| `SignalClient` (phone) | Raw RFC6455 WS to `8787 /ws`; connect timeout 4500 ms; `SO_TIMEOUT` 75000 ms; TCP keepalive + `TCP_NODELAY`; app ping every 20 s (payload = `elapsedRealtime`); writer queue 64, `AbortPolicy`; `connectionEpoch` fences stale writes; `MAX_FRAME_BYTES` 1 MiB |
| `ReconnectBackoff` (phone) | `INITIAL 1000 ms`, x2, `MAX 300000 ms` (5 min), jitter `0.75 + 0.25*rand` (75–100% of nominal), reset only after a connection survives `STABLE_CONNECTION_MS` 30 s |
| Sender (`server.js`) | One port `8787`, binds `0.0.0.0`; `/ws` gated by a 6-char pairing code only (**no token**); TV role is singleton (second TV evicts first with close `4001`); ping sweep every 30 s -> `terminate()` if no pong; fire-and-forget routing, no acks/ordering except transfer lifecycle |
| TV app (`js/app.js`) | Role `tv`, `pairCode = 'DIRECT'`; no app-level heartbeat (relies on `onclose`); backoff `750 ms` x2 cap `15000 ms`, reset after 30 s stable; reconnect-on-`visibilitychange`; watchdogs `AVPLAY_PREPARE_TIMEOUT 25000`, `AVPLAY_BUFFER_STALL 15000` (progress-gated re-arm), `transferStall 20000`; at-least-once terminal re-flush via `beanhouse:pending-terminals` |
| `TransferService` | `transferId` = 24 random bytes (`SecureRandom`) hex; `transfer-ack` on terminal; generation counters fence stale replies; `TransferPreflightGate` dedupe (`PREFLIGHT_TIMEOUT 4000 ms`); offer watchdogs 12000/20000 ms; `serveWatchdog` every 30 s, stall force-close at 120000 ms; `renewTerminalAttempt` mints a fresh token for retries |
| `InstallIdentity` | `"phone-" + uuid`; stored in **plain** `SharedPreferences` (`transfer_state`/`source_id`), NOT keystore; it is an identifier broadcast in the clear via `source-info`, **not a secret** |

---

## 1. Latency budget

Target: key press -> visible reaction <~100 ms perceived. The only way to hit
that on a wireless path is to **never block the UI on the network** — the frame
that acknowledges the press is painted locally (optimistic), and the network
round trip only confirms or rolls back.

### Where the milliseconds go

**TV-level (phone -> TV directly, preferred for remote keys):**

| Segment | LAN | tailscale (100.x) |
|---|---|---|
| Touch -> input event -> handler | 5–15 ms | 5–15 ms |
| Serialize key frame + WS write (warm socket) | 1–3 ms | 1–3 ms |
| Phone -> TV network one-way | 2–8 ms | 15–40 ms (WireGuard + relay/DERP if no direct route) |
| TV Samsung firmware applies key | 20–60 ms | 20–60 ms |
| **Total wire time to effect** | **~30–85 ms** | **~45–120 ms** |

**App-level (phone -> sender -> TV, required for BeanHouse-app actions):**

| Segment | LAN | tailscale |
|---|---|---|
| Touch -> handler -> WS write | 6–18 ms | 6–18 ms |
| Phone -> sender one-way | 2–8 ms | 15–40 ms |
| Sender parse + route (`send()` sync, no queue) | 1–3 ms | 1–3 ms |
| Sender -> TV one-way | 2–8 ms | 15–40 ms |
| TV app handles + repaints | 16–50 ms | 16–50 ms |
| **Total wire time to effect** | **~30–90 ms** | **~55–150 ms** |

The relay **doubles the network hops** and adds a process. Design rules that fall
out of this:

1. **Use the direct phone->TV socket for TV-level remote keys.** Never relay a
   Samsung key press through the sender — that is two hops for something the TV
   firmware executes locally in one.
2. **Keep both sockets warm.** Cold-connect is 4500 ms (connect timeout) + TLS
   for `wss:8002`. A press must land on an already-open socket. Heartbeat keeps
   NAT/tailscale mappings alive (see §3).
3. **Optimistic UI is mandatory on tailscale.** With 55–150 ms of wire time,
   only a locally-painted press feels instant. The network result reconciles.
4. **`TCP_NODELAY` on both sockets** (already set on `SignalClient`) — no Nagle
   coalescing delay on a 1-byte key frame.

---

## 2. Optimistic-update + ack-reconcile rule, per action type

The rule is chosen by whether the action is **idempotent** and whether **ground
truth is observable**. Three classes:

### A. D-pad / navigation keys — fire-and-forget optimistic

`KEY_UP/DOWN/LEFT/RIGHT/ENTER/RETURN/HOME`, ambient nav.

- **UI:** paint the press instantly (button depress animation, focus-move
  prediction if the panel mirrors the TV grid). No spinner, ever.
- **Send:** one frame, no waiting. TV-level = Samsung key; app-level =
  `navigation-audit-request`.
- **Ack:** none required for correctness. Optionally reconcile focus from the
  next `navigation-audit-result` snapshot if the panel renders a focus preview.
- **On loss:** do nothing. A dropped d-pad press is a non-event — the user sees
  the TV didn't move and presses again. **Never auto-retry a d-pad key** (a
  delayed duplicate = a double-move, worse than a drop). Idempotent per-press but
  NOT per-retry.
- **Rationale:** navigation is self-correcting by human feedback loop; latency of
  truth doesn't matter, latency of feel does.

### B. Volume (and any relative delta) — optimistic with confirmed level from telemetry

`KEY_VOLUP/VOLDOWN/MUTE`.

- **The hazard:** `volume + N` is **not idempotent**. A retried `VOLUP` after a
  silent socket drop moves volume twice. Do NOT blind-retry deltas.
- **UI:** move the on-screen volume bar optimistically by the local step.
- **Two-tier design:**
  - *Preferred — absolute set.* If the plane exposes an absolute volume (Samsung
    `ms.remote.control` has no reliable absolute set on all models; the TV app
    can expose one over the relay), send `setVolume(level)`. Absolute set **is**
    idempotent — safe to retry, safe to coalesce rapid presses into the final
    value (send only the last within a 60 ms debounce window).
  - *Fallback — relative with ack-before-next.* If only `VOLUP/VOLDOWN` exist,
    treat each step as a command that must be **acked before the next delta is
    sent** (serialize; see §4). Never have two unacked deltas in flight.
- **Reconcile:** the TV reports actual volume in the now-playing telemetry
  (new field). When the confirmed level arrives, snap the bar to truth. If the
  optimistic bar and the confirmed level disagree beyond one step after the
  in-flight window drains, the confirmed level wins and the bar corrects.
- **On loss:** roll the optimistic bar back to last-confirmed level (not to
  zero) once the watchdog fires; do not resend.

### C. Launch-app / power / input-switch — pending state with timeout

Launch BeanHouse app, `KEY_POWER`, input source change, Wake-on-LAN.

- **UI:** explicit **pending** state — "Launching…", "Waking…", "Switching
  input…" with a determinate-feeling spinner and a visible timeout. This is the
  one class where a spinner is correct, because the effect genuinely takes
  seconds and the user must not think it's instant-and-broken.
- **Send:** one command, record a `commandId`, arm a timeout.
- **Ack tiers** (mirror `transfer-status`): `delivered` (relay/socket accepted)
  -> `applied` (TV confirms app foregrounded / power state changed via telemetry
  or a fresh remote-WS connection) -> resolved. Show "pending" until `applied`.
- **Timeouts** (see §3 for WoL): launch app 8000 ms; input switch 6000 ms;
  power-on/WoL 12000 ms (TVs take ~5–10 s to boot the app).
- **On timeout:** move to a failed-with-recovery state offering the exact next
  step (retry launch, resend WoL, "open input manually"). Never silently spin
  forever — the pending watchdog (§4) guarantees resolution.

### Summary table

| Action class | UI on press | Retry policy | Truth source | On loss/timeout |
|---|---|---|---|---|
| D-pad / nav | Instant optimistic | **Never** auto-retry | audit snapshot (optional) | No-op; user re-presses |
| Volume (delta) | Optimistic bar | Ack-before-next; never blind | telemetry volume level | Roll bar to last-confirmed |
| Volume (absolute) | Optimistic bar | Safe to retry/coalesce | telemetry volume level | Resend last value |
| Play/pause/seek | Optimistic transport state | Retry only if idempotent (absolute seek yes, toggle no) | now-playing telemetry | Reconcile to telemetry |
| Launch/power/input/WoL | **Pending** + timeout | Retry the whole command w/ new id | remote-WS reconnect + telemetry | Failed state + explicit recovery |

Note on play/pause: a bare **toggle** is not idempotent (double-fire = no-op or
wrong state). Prefer explicit `play`/`pause`/`stop` (each idempotent to the
target state) over a toggle so retry is safe.

---

## 3. Connection model

Three transports held by the phone:

1. **App-control socket** — `SignalClient` WS to `8787 /ws`, role `sender`,
   pairing code. Carries app-level commands, transfers, and now-playing telemetry.
2. **TV-remote socket** — new Android WS (OkHttp) to Samsung `ws:8001` (unpaired
   token handshake) / `wss:8002` (paired). Carries TV-level keys.
3. **WoL UDP** — no persistent socket; a `DatagramSocket` opened on demand to
   broadcast a magic packet to the TV MAC on port 9 (and directed-broadcast
   `x.x.x.255`).

### LAN vs tailscale selection — mirror the adb preference

The phone already prefers tailscale for adb; mirror that ordering, but with a
LAN-fast-path because LAN is 3–5x lower latency (§1):

- Endpoint list is user-ordered (`SignalEndpointList` does not auto-detect;
  shipped default `"192.0.2.75,198.51.100.15"` = LAN first, tailscale second).
  Runtime selection is `SignalClient`'s **sticky-preferred** iteration: start at
  the last-good host (`activeHost`), round-robin on failure.
- **Rule:** try LAN first (fast when home), fail over to tailscale `100.x`
  (works anywhere) after the 4500 ms connect timeout or first read failure.
  Once tailscale connects, it becomes sticky until it drops — do not thrash back
  to LAN mid-session; re-probe LAN only on the next reconnect cycle.
- The TV-remote socket and WoL need the **TV's LAN IP + MAC**; over tailscale a
  Samsung TV is typically not on the tailnet, so TV-level control is **LAN-only**.
  Off-LAN, the TV-remote plane is legitimately unavailable — the UI must show it
  (see health below), and app-level control (which does traverse tailscale via
  the sender) remains the fallback.

### Reconnect / backoff / heartbeat — reuse shipped policy

- **Phone app-control:** reuse `ReconnectBackoff` exactly (1 s -> 5 min, x2,
  75–100% jitter, 30 s stable reset). App ping every 20 s; `SO_TIMEOUT` 75 s is
  the hard liveness bound.
- **Phone TV-remote:** same backoff shape but a **tighter cap** — a remote you
  press should reconnect fast. Use 500 ms initial, x2, **cap 10 s** (a stuck 5-min
  backoff on the remote socket would feel broken). Samsung `8002` sends its own
  WS pings; answer them and add a 20 s app ping.
- **Sender side** already sweeps dead sockets every 30 s (`terminate()` on missed
  pong) — nothing to add.

### Two-socket health, shown separately

The critical UX truth: **app-control up while TV-remote down is a real, common
state** (phone left the LAN; TV asleep; token not yet paired). The panel must
render each transport independently, never collapse them into one "connected"
dot:

| App-control | TV-remote | Panel state |
|---|---|---|
| up | up | Full control. All buttons live. |
| up | down | App actions live; TV-level keys greyed with "TV remote unavailable — on LAN?" WoL/power still offered via app-level wake path if reachable. |
| down | up | TV keys live (direct); app actions greyed "reconnecting to house…" with backoff countdown. |
| down | down | "Disconnected." Offer WoL (if MAC known + on LAN) and a manual reconnect. |

Each dot shows its own backoff/heartbeat state: green (heartbeat fresh), amber
(reconnecting, show attempt count/next-retry from `failureCount()`), red (gave
up / off-LAN). Use `shouldLogFailure` throttling for the log, not the UI — the UI
always reflects current truth.

---

## 4. Command reliability — idempotency, ordering, acks

### Command envelope (new, modeled on `transferId`)

Every app-level command carries:

```
{ type:'rc-command', commandId:<24-byte SecureRandom hex>, action:<enum>,
  arg:<optional>, gen:<clientGeneration>, ts:<epochMs> }
```

- `commandId` — dedupe key. The TV keeps a small LRU of recently-applied
  `commandId`s (cap ~64) and **drops duplicates** -> idempotent delivery even if
  a retry arrives after the original already applied. Mirrors
  `TransferPreflightGate` (`STALE` on duplicate/unknown).
- `gen` — client generation counter; bumped on every reconnect. The TV ignores
  commands stamped with a superseded `gen` after a reconnect, mirroring the
  `signalGeneration`/`playbackId` guards already in both apps.

### Acks — three states, and what the UI does

Mirror the shipped `transfer-status` lifecycle:

| Ack | Meaning | UI |
|---|---|---|
| `delivered` | Socket/relay accepted the frame (`send()` returned true) | keep optimistic; for pending-class, spinner continues |
| `applied` | TV executed it and echoes new state (with `commandId`) | resolve: snap UI to confirmed truth, clear pending |
| `failed` | TV rejected (bad input, wrong state, unsupported) | roll back optimistic change; show reason + recovery |

For fire-and-forget d-pad, only `delivered` is used (and only to update the
socket-health dot); `applied` is optional focus reconciliation.

### Ordering — what a reconnect breaks

WS is per-socket FIFO, so in steady state commands arrive in order. The failure
is a **reconnect mid-flight**: the sender's `send()` is fire-and-forget with no
retry, and a replaced/closed socket **silently drops in-flight frames**
(`delivered=false` is only logged). The TV role is also singleton — a duplicate
TV register **evicts** the old socket (close `4001`), so a flapping TV can strand
commands. Design responses:

- **Never assume delivery from `send()` returning true at the phone** — that only
  means the local writer queue accepted it (queue cap 64, `AbortPolicy` -> a full
  queue throws, surfaced as "reconnect and retry", same as `sendTransferControl`).
- **A command with no `applied` within its window is treated as not-applied** and
  is eligible for re-send **with the same `commandId`** (dedupe makes the re-send
  safe) — but only for idempotent actions. Non-idempotent deltas (volume, toggle)
  are **not** re-sent; they reconcile from telemetry instead.
- **On reconnect, drain the in-flight table:** anything unacked and idempotent is
  re-sent once with its original `commandId`; anything non-idempotent is dropped
  and the UI resyncs from a fresh telemetry snapshot (`source-request`-style pull).

### No-double-fire on retry

The core rule, restated: **retry is only ever safe for idempotent actions.**

- Absolute set (`setVolume(40)`, `seek(120s)`, `play`/`pause`/`stop`,
  `launchApp`) — retry freely; `commandId` dedupe + absolute semantics make a
  duplicate a no-op.
- Relative delta (`VOLUP`, toggle, `seek(+10)`) — **ack-before-next**: at most one
  unacked delta in flight per axis; the next press is queued locally until the
  prior acks or its watchdog fires. This bounds the damage of a lost ack to zero
  double-fires.

### Stuck-pending watchdog

Mirror `serveWatchdog` (30 s interval, 120 s stall) and the playback watchdogs
(progress-gated re-arm):

- Each pending-class command arms a timeout (§2C). If no `applied`/`failed` by
  deadline -> transition to failed-with-recovery, roll back optimistic UI, clear
  the in-flight entry. No command may sit "pending" past its deadline — the
  watchdog is the guarantee that the UI is never permanently stuck.
- For progress-bearing pending (e.g. WoL -> boot -> launch), use the TV app's
  **progress-gated re-arm** pattern: re-arm the timeout only when a new milestone
  is observed (WoL sent -> ping answers -> remote-WS connects -> app foregrounds).
  A milestone that stops advancing times out even while lower layers are "alive."

---

## 5. Telemetry trust — the now-playing mirror

New TV -> phone push (does not exist today). It **will** go stale (TV backgrounded
via `visibilitychange` -> `avplay.suspend`; socket dropped; TV app crash). Treat
every telemetry value as **last-known with an age**, never as live truth.

### The push

TV emits `now-playing` on state change **and** on a low-rate keepalive (every
5 s, aligned with the existing `resumeCheckpointTimer`), carrying
`{title, positionMs, durationMs, playState, volumeLevel, muted, seq, ts}`.
`seq` is monotonic so the phone drops out-of-order/duplicate frames. This mirrors
the TV's existing at-least-once `transfer-status` + `pending-terminals` flush.

### Staleness detection

- Every telemetry frame stamps arrival time. A **freshness clock** on the phone
  ticks the displayed position locally between frames (so the scrubber advances
  smoothly at 1x without waiting on 5 s pushes), but only within a **staleness
  budget**: if no frame for >7 s (keepalive 5 s + slack), mark the mirror
  **STALE**. Mirror the TV's own `transferStall` logic (20 s -> `stalled`) but
  tighter, because a remote must notice faster.
- On app-control socket down: immediately mark telemetry **DISCONNECTED** (don't
  wait for the 7 s budget — the transport is gone, so truth is gone).

### UI

- Fresh: live values, locally-ticking position.
- Stale (>7 s, socket still up): freeze the values, dim them, show "last known
  Ns ago". Do not keep ticking the scrubber past the staleness budget — a moving
  scrubber that's actually frozen is the panel *lying about state*, the cardinal
  sin.
- Disconnected: "last known" snapshot with a disconnected badge; controls that
  depend on live state (scrubber) disabled, blind controls (power, launch) still
  offered.

### Resync on reconnect

On every app-control reconnect, the phone bumps `gen` and **pulls a fresh
snapshot** (`source-request`-style), exactly as the TV does on `peer-ready`. The
first post-reconnect `now-playing` (higher `seq`) replaces the stale mirror
atomically — no merging of pre/post-reconnect state.

---

## 6. TV asleep / off — the hardest case

### Detection

- **TV-remote socket refused** — connect to `8001/8002` fails fast (connection
  refused, not timeout) when the TV is off; a timeout more likely means off-LAN.
- **No telemetry + app-control shows TV `peer-left`** — the sender broadcasts
  `peer-left role:'tv'` when the TV socket drops; combined with a refused remote
  socket, that's "TV asleep/off" with high confidence.
- Distinguish from "TV on, app crashed" (§7): if the Samsung `8001` handshake
  succeeds but the BeanHouse app is not foreground, the TV is **on** — offer
  launch, not WoL.

### Wake-on-LAN

- Send a magic packet (6x `0xFF` + 16x TV MAC) via UDP to port 9, both to the
  subnet directed broadcast (`x.x.x.255`) and `255.255.255.255`. Needs the TV
  **MAC** (persist it when first paired) and works **LAN-only** (broadcast does
  not cross tailscale). Acquire a `MulticastLock`/`WifiLock` around the send;
  none exists yet, so this is new.
- Fire 3 packets ~200 ms apart (cheap, lossy UDP).

### Power-on latency + waking state

TVs take ~5–10 s to boot into an app. Model it as a pending-class action (§2C)
with **progress-gated milestones**:

```
[Asleep] --WoL sent--> [Waking] --ICMP/8001 answers--> [Booting]
   --remote-WS connects--> [Launching app] --telemetry/peer-ready--> [Ready]
```

- `[Waking]` timeout 12000 ms with a visible "Waking your TV…" state and a
  countdown feel. Re-arm the timeout on each milestone (packet sent -> host
  answers -> socket connects -> app foregrounds), so a stall at any layer fails
  distinctly.
- **Fallback on timeout:** "Couldn't wake the TV" with (a) resend WoL, (b) "turn
  it on manually," (c) if `8001` answered but app never came up, jump to the
  launch-app path instead of WoL.

### Launch-the-app after wake

Once the TV answers, send the launch command (Samsung `ms.channel` app-launch by
app id over the remote WS, or the app-level relay if the app auto-connected).
Treat as pending-class with the 8000 ms launch timeout; resolve on the first
`peer-ready`/`now-playing` from the app.

### Full connection + WoL state machine

```
                +-----------------------+
                |     DISCONNECTED      |<-------------------+
                | (both sockets down)   |                    |
                +-----------------------+                    |
                   | try LAN then TS       | socket close    |
                   v (per-endpoint 4.5s)   | / SO_TIMEOUT    |
                +-----------------------+  | / peer-left     |
        +------>|     CONNECTING        |  |                 |
        |       +-----------------------+  |                 |
        |          | app-ctrl open          |                |
        | backoff  v                        |                |
        | (1s->5m) +-----------------------+ |               |
        +----------|  APP-CONTROL UP       |-+               |
                   |  (TV-remote unknown)  |                 |
                   +-----------------------+                 |
                    |          |                             |
       remote WS ok |          | remote refused + peer-left  |
                    v          v                             |
        +---------------+   +-----------------------+        |
        |   FULLY UP    |   |     TV ASLEEP/OFF     |--------+
        | both sockets  |   +-----------------------+   give-up->DISCONNECTED
        +---------------+       | WoL (LAN + MAC)
             ^                  v
             |          +-----------------------+
             |          |       WAKING          | 12s timeout, re-arm per milestone
             |          +-----------------------+
             |            | host answers 8001
             |            v
             |          +-----------------------+
             |          |       BOOTING         |
             |          +-----------------------+
             |            | remote-WS connects
             |            v
             |          +-----------------------+
             |          |    LAUNCHING APP      | 8s timeout
             |          +-----------------------+
             |            | peer-ready / now-playing
             +------------+
```

Each edge failure returns to the nearest recoverable state with a distinct UX
(refused -> WoL offer; timeout -> off-LAN warning; give-up -> manual reconnect).

---

## 7. Security model — with honest scope

### The trust boundary, stated plainly

This is a **personal device on a tailnet-trusted / home-LAN network**. The threat
model is: an attacker who is already on the LAN or tailnet. We do NOT over-engineer
for a hostile-internet exposure the device doesn't have. But we DO call out the
real gaps so they're a conscious choice, not an accident.

### App-level — sender source token

- The `sourceToken` (`server.js`, default hardcoded, overridable via
  `SOURCE_TOKEN` env) guards **HTTP media/prepare endpoints only**, via `?token=`
  query string, compared with plain `===` (not constant-time).
- **The WS `/ws` handshake has NO token.** It is gated only by a 6-char pairing
  code (`/^[A-Z0-9]{6}$/`; the TV uses the constant `'DIRECT'`). Anyone who can
  reach `8787/ws` and knows/guesses a 6-char code joins a room as `tv` or
  `sender` — can inject commands, evict the real TV (singleton eviction, close
  `4001`), and read relayed state. **This is the load-bearing app-level gap.**
- Honest scope: acceptable **only** because `8787` is meant to live on the LAN /
  tailnet, not the internet. Mitigations, in priority order:
  1. **Do not expose `8787` to the internet** — no port-forward; reach it over
     tailscale, whose device auth is the real perimeter.
  2. Consider a WS-handshake token check (reuse `sourceToken` in the upgrade
     request) so LAN presence alone isn't authorization. Low effort, closes the
     inject/evict gap. Use a constant-time compare.
  3. Replace the constant `'DIRECT'` pairing code with a per-install random code
     if multiple TVs ever share a sender.

### TV-level — Samsung remote API token

- Pairing: first connect to `ws:8001` triggers an **on-TV allow prompt**; the TV
  returns a token in the `ms.channel.connect` event; subsequent connects use
  `wss:8002?...&token=<token>`. The token **is the auth** — whoever holds it can
  send any remote key to the TV.
- **Storage (Android):** the Samsung token and the TV MAC must go in
  **`EncryptedSharedPreferences` (Android Keystore-backed)**, NOT the plain
  `SharedPreferences` that `InstallIdentity`/`source_id` uses. The offline tool
  stores it as a `0600` file; the phone must do better because a phone is lost/
  stolen more than a server. Never log the token (extend `StructuredLogPolicy`
  redaction to cover it).
- `wss:8002` uses `rejectUnauthorized:false` (self-signed TV cert). That means no
  cert pinning — a LAN MITM could impersonate the TV. Accept this for a personal
  LAN; note it. Pinning the TV's self-signed cert on first pair would harden it.

### What an attacker on the LAN/tailnet can do (and can't)

- **Can:** with LAN presence + a guessed 6-char code, inject/read app-level
  commands and evict the TV. With the Samsung token (if exfiltrated), drive the
  TV remote. With LAN presence, send WoL (harmless) and hit the unauthenticated
  ports below.
- **Can't (materially):** reach any of this from the internet unless a port is
  forwarded — the tailnet ACL and the absence of port-forwards are the real
  perimeter. No credential store beyond these two tokens; there's no account
  takeover surface.

### Exposed ports — the honest inventory

| Port | Owner | Auth | Exposure |
|---|---|---|---|
| `8787/ws` | sender | 6-char code only (**no token**) | `0.0.0.0` — full LAN/tailnet |
| `8787` HTTP | sender | `sourceToken` query (plain `===`) | `0.0.0.0` — full LAN/tailnet |
| `8790` HTTP | phone media/catalog | (media serving; per-transfer tokens) | LAN |
| `8001` | Samsung TV | on-TV allow prompt -> token | LAN, unauthenticated until paired |
| `8002` | Samsung TV | paired token, self-signed TLS, no pinning | LAN |

Bottom line: two secrets matter — the sender `sourceToken` and the Samsung
remote token. Store the Samsung token in Keystore-backed encrypted prefs, keep
`8787` off the public internet, and the residual risk (unauthenticated `/ws`,
unpinned `8002`, LAN-open `8001`) is a deliberate, scoped acceptance for a
personal tailnet device — not an oversight.

---

## 8. Failure-mode -> recovery matrix

| # | Failure | Detection | UI state | Recovery |
|---|---|---|---|---|
| 1 | **TV off / asleep** | Remote socket refused + `peer-left role:'tv'`; no telemetry | "TV is off" + Wake button (if MAC known & on LAN) | WoL magic packet -> WAKING (12 s, milestone re-arm) -> launch app. Fallback: resend / manual power |
| 2 | **Wrong input source** (TV on, showing another HDMI) | `8001` answers but no BeanHouse `peer-ready`; telemetry absent | "TV on, app not in front" | Launch-app command (pending, 8 s); if input-switch supported, `KEY_HDMI`/source select; else "select input manually" |
| 3 | **Samsung token expired/revoked** | `wss:8002` handshake rejects / on-TV prompt re-appears | TV-remote dot red, "re-pair remote" | Re-run `8001` pair flow (on-TV allow), mint + store new token in Keystore prefs; app-level control unaffected meanwhile |
| 4 | **Sender down** | App-control connect fails all endpoints; backoff climbing | App actions greyed, "reconnecting to house… next try in Ns" | `ReconnectBackoff` (1 s->5 min); TV-level keys stay live (direct); manual "retry now" resets backoff |
| 5 | **Tailnet down** (off-LAN, no TS) | Both LAN and `100.x` endpoints fail connect | "Can't reach home network" | Retry when network returns (Android connectivity callback); TV-level also unavailable (LAN-only) — say so honestly |
| 6 | **TV app crashed, TV on** | `peer-left role:'tv'`/telemetry DISCONNECTED but `8001` answers | Telemetry shows "last known … disconnected"; TV-remote may still work | Relaunch app (pending); TV-level keys remain usable to navigate manually; resync telemetry on `peer-ready` |
| 7 | **Phone backgrounded** | Own `visibilitychange`/lifecycle; sockets may be reaped by OS | On resume: sockets may be dead | On foreground: bump `gen`, reconnect both sockets, pull fresh telemetry snapshot (mirror TV's reconnect-on-visible) before trusting any displayed state |
| 8 | **Command lost mid-flight** (reconnect drops in-flight frame) | No `applied` within window; watchdog fires | Optimistic change rolled back / pending resolved to failed | Idempotent: re-send once with same `commandId` (dedupe-safe). Non-idempotent (volume delta, toggle): do NOT resend — resync from telemetry |
| 9 | **Stale telemetry** (TV backgrounded / suspend) | No `now-playing` for >7 s | Freeze + dim values, "last known Ns ago", stop ticking scrubber | Auto-refresh on next frame (higher `seq`); on reconnect pull fresh snapshot |
| 10 | **Duplicate/late ack** (retry race) | `commandId` already in applied-LRU, or superseded `gen` | none (silently correct) | TV drops duplicate (`TransferPreflightGate`-style STALE); phone ignores acks for stale `gen` |
| 11 | **TV socket evicted** (duplicate TV register, close `4001`) | App-control `peer-left`/`peer-ready` churn | Brief "TV reconnected" reconcile | On new `peer-ready`, bump `gen`, resync; drop any command stamped with the old `gen` |
| 12 | **Volume double-fire risk** (lost VOLUP ack) | Second press while prior delta unacked | Second press queued locally, not sent | Ack-before-next serialization; on ack, release queued press; on watchdog, roll bar to last-confirmed level |
| 13 | **Writer queue full** (phone) | `SignalClient.send()` false / `AbortPolicy` throw | "Reconnect and retry" (as `sendTransferControl`) | Surface transient error; command not marked delivered; user retries after socket recovers |
| 14 | **Log/disk stall on sender** | (server-side) diagnostics buffer grows; fallback `appendFileSync` | Possible relay latency spike | Out of phone's control; phone's watchdogs (§4) still resolve pending commands on timeout regardless |
| 15 | **Cold socket on first press** | No warm socket; 4.5 s connect | Pending, "connecting…" | Keep sockets warm via heartbeat; first-press after idle shows connecting rather than dropping the press |

---

## 9. Design invariants (the two promises, enforced)

**Feels instant:**
- Every press paints locally in the same frame; the network never gates the UI.
- TV-level keys go direct (one hop), not through the relay.
- Sockets stay warm (20 s heartbeat, `TCP_NODELAY`); no cold-connect on a press.
- Optimistic on both planes; pending spinner ONLY for genuinely-slow actions
  (launch/power/WoL), never for d-pad/volume.

**Never stuck or lying:**
- Every pending command has a watchdog and a terminal state — nothing spins
  forever.
- Non-idempotent actions never blind-retry; they reconcile from telemetry, so a
  lost ack can't double-fire.
- Telemetry is always labelled fresh / stale / disconnected; a frozen value is
  never animated as if live.
- Two sockets are shown as two health states; "half up" is a first-class,
  honestly-rendered condition.
- Every reconnect bumps a generation and pulls fresh truth; stale state is
  replaced atomically, never merged.
