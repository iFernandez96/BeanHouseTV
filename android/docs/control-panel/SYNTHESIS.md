# BeanHouse Control Panel — master design + build plan

Synthesis of the six design deep-dives (2026-07-16). Read the individual files for
full detail:
- `tv-control-protocol.md` — Samsung TV plane (verified live against the TV)
- `app-control-protocol.md` — BeanHouseTV app plane (WS extension)
- `android-architecture.md` — how the APK evolves
- `ux-interaction.md` — screen-by-screen product design (Fable)
- `visual-design.md` — the visual system (Fable)
- `reliability-security.md` — the robustness + security contract

> **[Rev 2026-07-16 pass 2]** A revision pass supersedes parts of this synthesis —
> see `design-revision-all-features.md`. Headlines: the product is **TV-first**
> (the landing surface is a television remote; BeanHouse app control is the
> secondary surface); **volume/mute moved to the APP plane** via Tizen
> `tizen.tvaudiocontrol` (absolute 0–100 with read-back, no pairing); the Samsung
> token now gates ONLY power-off / input / generic keys, acquired **just-in-time**
> with a wordless pairing card (no setup ceremony, first-run wizard deleted);
> tabs are **Remote · BeanHouse · Cast**. Sections below carry [Rev] markers
> where the revision overrides them.

## What we're building

The `com.beanhouse.sender` APK becomes a **control panel** — first a premium
**TV remote** (power, volume, input, launch, universal navigation for anything on
screen), and second a second-screen for the BeanHouseTV app — with the current
media-sending flow kept as one tab. Surfaces: **Remote** (TV-first, the default),
**BeanHouse** (app mirror/control), **Cast/Send**, **Settings** (gear push).
*(Naming/order revised per pass 2; was "Remote / Now Playing / Cast / Settings".)*

## The load-bearing insight: two control planes

Everything hangs off the fact that "control" splits cleanly in two, and each has a
different, already-available transport:

| Plane | What it does | Transport | Risk |
|---|---|---|---|
| **App plane** | drive BeanHouseTV's own UI: D-pad focus, play/pause, seek, open a movie, change screen, audio preset, subtitle on/off + size, **[Rev] master volume (absolute 0–100 + read-back) and mute** via `tizen.tvaudiocontrol` (`tv.audio` privilege) | the **existing sender WebSocket** the phone + TV already share (:8787 `/ws`) — additive `app-*` message types (now incl. `set-volume`/`set-mute` + `volume` telemetry) | **Low** — reuses a socket that's already hardened this session |
| **TV plane** | **[Rev] unpaired half:** launch the app (REST :8001), power-ON (WoL) — no token needed. **Paired half:** power-OFF, input/source, and the generic remote for non-BeanHouse contexts (`wss:8002` token'd keys) | **Samsung's own APIs** on the TV — `wss:8002` token'd keys, `POST :8001/applications/...` to launch, Wake-on-LAN for cold power-on | **Higher** — TLS to a self-signed cert, a one-time on-screen pairing (now **optional + just-in-time**), cold-TV timing |

**[Rev]** Net effect of the volume move: the entire daily product — wake, launch,
navigate, play, seek, open, **volume, mute**, subtitles, presets, cast — needs
**zero pairing**. The token gates only the universal-remote extras.

**All of this was verified against the live TV this session** — the app launches by id
(returned `running/visible`), the remote/token support is on, the MAC for WoL is known.
Nothing here is speculative.

## Cross-doc reconciliations (decisions the synthesis locks in)

1. **Telemetry rides the APP plane**, not the TV plane. The BeanHouseTV app pushes its
   own now-playing/screen/av-state/queue/health over the sender WS (`app-telemetry`).
   This resolves the open question in `android-architecture.md` §9 and `ux-interaction.md`
   §10. The phone is a live mirror of the app's real state.
2. **Message family is `app-*`** (`app-command` / `app-ack` / `app-telemetry` /
   `app-hello`), per `app-control-protocol.md` — not the placeholder `control-*` names
   the UX doc guessed. Acks carry a per-command lifecycle (`received → applied | failed
   | ignored | unsupported`) so the panel shows **real state, never an optimistic lie**.
3. **The two mid-movie controls the UX wants are already being built.** `set-audio-preset`
   and subtitle `size` are capability-gated `false` in app 0.6.1 — but the **audio-presets
   feature** (in flight now) and the **subtitle-size setting** (queued) are exactly those.
   When they land, the TV flips one `app-hello` capability flag each and the panel's
   preset/size cards light up automatically — no protocol change. The control panel and
   those two features are designed to meet.
4. **Stay Java/Views, not Compose** — the legacy `dx`/aapt build path (which we kept green
   through the rename) can't take AndroidX Compose. One shared `WebSocketConnection` base
   runs both protocol clients inside the one hardened `TransferService`.
5. **Server change is ~20 lines** — one routing block, no command whitelist (new commands
   never need a server bump), fully backward/forward compatible (unknown types are
   silently dropped by both server and TV, so old/new mixes degrade cleanly).

## Architecture in one diagram

```
com.beanhouse.sender  (Java/Views, dual-build preserved)
  MainActivity ── bottom nav ── Remote │ Now Playing │ Cast │ Settings
       │
  TransferService (existing hardened FGS) hosts:
       ├── SignalClient      → sender WS :8787  ── app plane (commands, telemetry)   [exists, extend]
       ├── TvRemoteClient    → wss :8002 + REST :8001 + WoL ── TV plane              [new, Phase 3]
       └── ControlStore      → one observable state (nowPlaying, tvState, health)    [new]
```

## Reliability + security contract (the short version)

- **Latency**: D-pad/keys fire-and-forget optimistic (<100ms feel); **[Rev] volume is
  now absolute `set-volume {level}` — idempotent and coalescable (last-writer-wins),
  the old "ack-before-next, never double-fire" caution is obsolete** (relative
  KEY_VOLUP remains only as the paired-amber fallback); launch/power are
  pending-with-timeout states.
- **TV asleep**: detect (socket refused) → offer Wake-on-LAN → "waking…" with a ~5-10s
  budget → then launch the app. WoL may need Network Standby on (wireless caveat flagged).
- **Truth**: acks resolve spinners; telemetry is authoritative state. Stale telemetry
  (dropped socket, TV backgrounded) shows "last known / disconnected", resyncs on reconnect.
- **Security**: honest tailnet scope. The sender WS is unauthenticated today (LAN/tailnet
  is the boundary, same as file transfer). The Samsung token lives in the Android Keystore.
  Recommended: pin the TV's self-signed cert rather than blanket trust-all. No cloud.

## Build plan (phased, risk-ordered)

**Phase 0 — scaffolding (no user-visible change).** Extract `WebSocketConnection` base
from `SignalClient`; add `ControlStore` + state model; lift the existing Cast/transfer UI
into a `CastSection` behind new bottom-nav. Everything still works exactly as today.

**Phase 1 — app-plane remote (the first real payoff, low risk).** The WS message types;
the ~20-line server routing block; the TV-side `remoteKey()` extraction + `dispatchAppCommand`
(phone drives the identical path as the physical remote); **[Rev] plus `set-volume`/`set-mute`
+ `volume` telemetry (tvaudiocontrol, `tv.audio` privilege) and the live volume rail — the #1
daily control now ships in the low-risk phase**; the phone Remote surface in its TV-first
layout (trackpad/D-pad/keys mode strip, one button tier — Samsung-plane elements present but
dormant). Shared golden fixtures across all three repos. **Ships a working "navigate +
play/pause + open + volume" remote over the socket that already exists.**

**Phase 2 — BeanHouse tab mirror.** `app-telemetry` producer on the TV; the phone's live
now-playing card (interpolated scrubber, drift-snap), transport, and the audio-preset +
subtitle cards (which light up as those features land). **[Rev]** The activity chip's
launch/WoL macro (unpaired REST + UDP) can land here too. Depends on Phase 1's ack plumbing.

**Phase 3 — TV plane paired half (smaller than before, lands on a working panel).**
`TvRemoteClient` (OkHttp `wss` + scoped trust), Samsung pairing handshake + Keystore token
store, SSDP discovery; wire **power-OFF / input / generic keys** into the dormant Remote
elements. **[Rev]** Volume/mute are no longer here (app plane); the on-screen "Allow" is no
longer a setup step — it fires **just-in-time** via the wordless pairing card when a dormant
control is first touched (see `design-revision-all-features.md` §4).

**Phase 4 — Settings + polish.** Consolidate hosts/TV endpoint/re-pair/diagnostics; the
premium-feel pass (haptics map, activity-chip macro, volume edge-rail, dim mode); Keys-face
polish (colored keys, input names) and the contextual phone keyboard. **[Rev]** The first-run
wizard/gesture tutorial is deleted from all phases.

## The premium bar (from the UX doc, what actually matters)

Latency + haptics on the core loop, the state-morphing BeanHouse activity chip, the
glowing volume edge-rail (**[Rev]** now showing the TV's TRUE absolute level live, moving
even when someone uses the physical remote), a truthful live mirror, and honest degraded
states. "A checkbox remote has all the same buttons; it loses on latency, reach, truth,
and failure." **[Rev]** Plus the intuitive-not-explanatory bar: no tutorials, no wizards,
state shown never narrated.

## Open items needing one on-device session (Phase 3 gate)
**[Rev]** These no longer gate anything daily — the core panel (incl. volume) ships without
them. Item 1 now happens naturally as the first just-in-time pairing, not a dev prerequisite.
New Phase-1 verification item: confirm `tizen.tvaudiocontrol` set/get/listener works in
BeanHouseTV with the `tv.audio` privilege on this set (expected: yes, standard TV privilege).
1. First `wss:8002` connect → Allow on the TV → capture + persist the real token.
2. Confirm `POST /applications/uyFx2sjYOv.BeanHouseTV` foregrounds from cold / backgrounded / on-HDMI.
3. Confirm WoWLAN wakes this *wireless* set from standby (or document "needs wired/Network-Standby").
4. WoL-over-tailscale: whether the desktop sender should proxy the magic packet when the phone is remote.
