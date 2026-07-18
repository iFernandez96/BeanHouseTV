# BeanHouse Control Panel — Android Architecture

Status: design proposal
Scope: evolve the `com.beanhouse.sender` sender APK into a full control panel where
media-sending is one of four surfaces. Single owner, sideloaded, Samsung S24 Ultra
driving a Samsung TV over LAN / tailscale.

This document owns **structure, state, lifecycle, connection managers, discovery, and
build impact**. UX detail is another agent's job. The TV-level and app-level wire
protocols are specified in the sibling docs `tv-control-protocol` and
`app-control-protocol`; this doc consumes them, it does not define them.

---

## 0. Ground truth from the current codebase

Everything below is anchored to what actually ships today. These facts are load-bearing
for the recommendations.

| Fact | Source | Consequence for this design |
|---|---|---|
| **No external dependencies at all.** `app/build.gradle.kts` has no `dependencies {}` block; `gradle.properties` sets `android.useAndroidX=false`. | build config | AndroidX, Compose, Material Components, LiveData, ViewModel, EncryptedSharedPreferences are all **off the table** without a foundational (build-breaking) change. |
| **Dual build.** Legacy `build-apk.sh` uses `aapt` + **`dx`** against `android-23` `android.jar`, `javac --release 8`. Gradle path compiles SDK 36 then rewrites the merged manifest back to legacy shape via `LegacyManifestShapeTask`. | `build-apk.sh`, `app/build.gradle.kts` | `dx` (legacy dexer, removed from modern build-tools) **cannot dex AndroidX/Compose/Kotlin metadata + multidex**. Compose would kill the legacy path outright. |
| **All UI is built programmatically in Java.** `MainActivity` is a single `ScrollView` of hand-built cards; the only resource is `res/values/styles.xml`. No XML layouts, no `Fragment`. | `MainActivity.java` | The house style is "build Views in code." Navigation should follow it, not import a nav framework. |
| **`SignalClient` is a hand-rolled RFC6455 client** over a raw `Socket`: masked frames, ping/pong heartbeat (20 s), fragmid reassembly, `ReconnectBackoff` with jitter, multi-host failover (up to 4 hosts, tried in order). 75 dense lines. | `SignalClient.java` | We already own a production WS client. A second WS (Samsung remote) is the *same shape*; extract a shared base rather than add OkHttp. |
| **`TransferService`** is a **bound + started** foreground service, `implements SignalClient.Listener`. FGS type `specialUse` on API 34+ (injected by the manifest transform). Lifecycle is *reconciled* by `ServiceStartupPolicy`: foreground only while `ACTIVE_TRANSFER / PREPARING / PAUSED_RECOVERABLE / SHARED_LIBRARY`; otherwise idle-stops after a 3 s grace. | `TransferService.java`, `ServiceStartupPolicy.java` | The hardened lifecycle is an asset. Reuse the one service; do **not** spin a second foreground service. |
| **UI observes state via a callback interface**, not LiveData: `Listener { onConnection(bool); onStatus(Status); onQueueChanged() }`, always re-posted to the main `Handler`. State itself is `volatile` fields on the service. | `TransferService.java` | We already have a working observer pattern. Generalize it into a small store; don't reach for AndroidX. |
| **Signal protocol** is JSON-over-WS on port **8787**, path `/ws`. Inbound `type`: `peer-ready`, `peer-left`, `source-request`, `transfer-preflight-result`, `transfer-status`. Outbound: `source-info`, offer, `transfer-ack`. Preparation uses plain HTTP on 8787. | `TransferService.onMessage`, `advertiseSource` | The sender WS is a live, typed bus. App-level control is **new message types on this existing socket** — the lowest-risk surface to ship first. |
| **Signal hosts** default to `192.0.2.75,198.51.100.15` (LAN + tailnet), user-editable, validated by `SignalEndpointList`. No mDNS. | `TransferService`, `SignalEndpointList.java` | The phone already reaches the *sender*. The *TV* is a different device/IP and needs its own resolution. |
| Host-test build lists every source + test file **explicitly** in `build-apk.sh`; the APK compile step globs `src/.../*.java`. | `build-apk.sh` | New pure-logic classes are auto-included in the APK, but their **host tests must be hand-added** to the two lists in `build-apk.sh`. |

### The single most important decision falls out of the table above

**Stay Java + Views. Do not introduce Compose or AndroidX.** Not for taste — for the
build. The legacy `dx`/`aapt` path and the parity-signature + manifest-shape machinery
(`LegacyManifestShapeTask`, `legacy-stable-ids.txt`, tri-signing) are all predicated on a
zero-AndroidX, dex-with-`dx`, framework-only app. Compose drags in Kotlin stdlib +
`androidx.compose.*` + multidex; `dx` cannot dex it, so the legacy build dies and the
dual-build parity guarantee is gone. A "measured Compose introduction" is not measured
here — it is a foundation swap that invalidates the entire packaging story. The control
panel is four screens of buttons, sliders, and a scrubber; the existing programmatic-View
idiom builds those comfortably. **Recommendation: extend the current idiom.**

---

## 1. Navigation / structure

### Recommendation: single `MainActivity`, in-house section swapper, bottom nav. No Fragments.

The codebase already proves that hand-built Views scale to a dense screen. We formalize
that into a tiny navigation shell rather than importing `Fragment` (the framework
`android.app.Fragment` is deprecated and its lifecycle glue is exactly the kind of
implicit state the current code deliberately avoids).

```
MainActivity (single Activity, singleTop, existing launch/SEND intent filters kept)
│
├── ControlPanelRoot : LinearLayout (vertical)
│     ├── SectionContainer : FrameLayout   ← exactly one Section attached at a time
│     └── BottomNav : LinearLayout          ← 4 equal-weight buttons, honey active tint
│
└── Section (in-house interface — NOT android.app.Fragment)
      interface Section {
        View onCreateView(Context, ControlStore, ServiceHandle);
        void onShown();    // start observing, refresh from store snapshot
        void onHidden();   // stop observing, release view-scoped resources
        String navId();    // "remote" | "nowplaying" | "cast" | "settings"
      }
```

Four sections, left to right in the bottom nav:

1. **RemoteSection** — D-pad, transport, volume, quick actions (launch app / power /
   input). Drives *both* control planes (see §2).
2. **NowPlayingSection** — live mirror of TV playback (title, scrubber, play/pause, audio
   preset, subtitle toggle + size), fed by TV → phone telemetry.
3. **CastSection** — the **existing** `MainActivity` body, lifted almost verbatim
   (browse phone media, queue, transfer). This is the current app, demoted to one tab.
4. **SettingsSection** — connection managers, host lists, TV IP + pairing, diagnostics
   export (the existing "Export support diagnostics" moves here).

Why a swapper and not `ViewPager`/tabs-with-fragments:

- **Consistency** with the "build Views in code, hold refs, no XML" house style.
- **No AndroidX** (`ViewPager2` is AndroidX; the old `ViewPager` is too, since
  `useAndroidX=false`). A `FrameLayout` + `setVisibility`/`removeView` is zero-dep.
- **State stays explicit.** Sections observe the `ControlStore` (§3) on `onShown` and
  detach on `onHidden`; there is no hidden fragment back-stack retaining listeners.
- The existing SEND / SEND_MULTIPLE share intents deep-link straight to CastSection by
  setting the initial `navId` in `onCreate` / `onNewIntent`.

`MainActivity` shrinks to: build the shell, own the `ServiceConnection`, host the
`ControlStore` observer, and route nav taps. The ~250 lines of Cast UI construction move
into `CastSection` unchanged.

---

## 2. Two connection managers

Both WebSocket clients are the same species as the existing `SignalClient`. The move is to
**extract the transport, keep two thin protocol clients, and host both inside the one
service.**

### 2.0 Extract a shared transport (refactor, behavior-preserving)

```
WebSocketConnection            (new — lifted verbatim from SignalClient internals)
  - RFC6455 framing, masking, ping/pong heartbeat, fragmid reassembly
  - multi-host failover, ReconnectBackoff, epoch fencing, writer thread
  - pluggable SocketFactory  ← plain Socket (sender) | SSLSocket (Samsung wss)
  - interface Listener { onOpen(); onMessage(String); onClosed(); }

SignalClient      = WebSocketConnection + sender handshake (GET /ws, port 8787, ws://)
TvRemoteClient    = WebSocketConnection + Samsung handshake (GET /api/v2/channels/..., wss://)
```

`SignalClient`'s current byte-for-byte behavior is preserved (its host tests —
`ReconnectBackoffTest`, `SignalEndpointListTest`, the WS-shape source tests — must stay
green through the extraction). This is the first PR because it de-risks everything after
it and ships with **zero functional change**.

### 2.1 (a) SignalClient — extend for app-commands + telemetry

The sender WS is already a live typed bus. App-level control adds **new outbound and
inbound `type`s on the same socket** (defined in `app-control-protocol`), routed through
the existing `TransferService.onMessage` switch and a new `sendAppCommand(...)`:

- Outbound (phone → sender): `app-command` (launch title/app, seek, play/pause, subtitle
  toggle+size, audio-preset), `app-subscribe` (ask the sender to start streaming
  now-playing telemetry).
- Inbound (sender → phone): `now-playing` (title, position, duration, state, presets),
  `app-command-ack` (correlation id + accepted/rejected), plus the existing transfer
  traffic untouched.

No new socket, no new discovery, no pairing. **This is the lowest-risk functional feature
and ships first among the real features.**

### 2.2 (b) TvRemoteClient — NEW, its own lifecycle

A second `WebSocketConnection` to the **Samsung remote API** (per `tv-control-protocol`).
Distinct concerns from the sender client:

- **Endpoint.** Samsung Tizen remote: `wss://<tv-ip>:8002/api/v2/channels/samsung.remote.control?name=<b64>`
  (TLS, newer sets) with `ws://<tv-ip>:8001/...` fallback (older sets). Reuses
  `WebSocketConnection` with an `SSLSocketFactory` that trusts the TV's self-signed cert
  (framework `SSLContext` + a scoped permissive `TrustManager` — LAN-only, single device;
  documented as an intentional, bounded exception, not app-wide cleartext).
- **Pairing token.** First connect returns a `token`; subsequent connects must present it
  (`...&token=<token>`). The TV shows an on-screen allow prompt on first pair.
- **Token storage — encrypted prefs, but NOT EncryptedSharedPreferences.** That class is
  AndroidX (unavailable). Use the **framework Android Keystore** (API 23+, already our
  `minSdk`): generate an AES-GCM key in the `AndroidKeyStore` provider, encrypt the token
  blob, store ciphertext + IV in the normal `SharedPreferences` (`allowBackup=false`
  already set). A small `SecureTokenStore` helper wraps this. Pure framework, zero dep.
- **Reconnect.** Own `ReconnectBackoff` instance, but the TV is frequently *off*. Distinguish
  "TV off / unreachable" (expected, back off quietly, offer Wake-on-LAN) from "connected".
- **Wake-on-LAN.** A `WolClient`: a UDP magic packet (6×`0xFF` + 16×MAC) via
  `DatagramSocket` broadcast. Pure `java.net`, no dep. The Remote surface's "power on"
  quick action sends WoL, then TvRemoteClient attempts connect on a short retry.
- **Quick actions** map to key events (`KEY_POWER`, `KEY_HDMI`, `KEY_VOLUP`, D-pad,
  `KEY_HOME`) and app-launch (`ed.apps.launch` / DIAL) per `tv-control-protocol`.

### 2.3 How they share the service and one ConnectionState

Both clients live inside `TransferService` (renamed conceptually to the "control session"
host, but keep the class name + FGS `specialUse` justification to avoid churning the
manifest transform and R8 keeps). The service owns:

```
TransferService (the one service)
 ├── SignalClient      signal        (sender plane — WS 8787)     [existing]
 ├── TvRemoteClient    tvRemote      (TV plane — wss 8002/ws 8001) [new]
 ├── WolClient         wol           (UDP magic packet)           [new]
 ├── SecureTokenStore  tokenStore    (Keystore-wrapped prefs)     [new]
 └── ControlStore      store         (single observable snapshot) [new, §3]
```

Both clients report **into `ControlStore`**, never straight to the UI. `ControlStore`
holds one aggregated `ConnectionState` the UI observes:

```
ConnectionState {
  SenderLink   sender = { DISCONNECTED | CONNECTING | CONNECTED, activeHost, tvPeerReady }
  TvLink       tv     = { OFF_OR_UNREACHABLE | CONNECTING | PAIRING | CONNECTED, tvIp, paired }
  boolean      transferActive          // from existing Status
}
```

The Remote surface can send a given action down **whichever plane owns it**: TV power /
input / volume → `tvRemote`; launch a specific media title / seek within a cast → `signal`
app-command. The UI reads capability from `ConnectionState` (e.g. grey the D-pad if
`tv.state != CONNECTED`, show "Wake TV" if `OFF_OR_UNREACHABLE`).

---

## 3. State management — one observable store

### Recommendation: a small hand-rolled `ControlStore`, not MVVM/LiveData.

LiveData/ViewModel are AndroidX. We already have the winning pattern in the codebase
(volatile state + a `Listener` re-posted to the main `Handler`); we generalize it into one
store so all four surfaces read from a single source of truth.

```
ControlStore  (lives in the service, mutated only on the main Handler)
  - immutable snapshot:  AppState { ConnectionState conn; NowPlaying np; TvState tv; TransferStatus xfer }
  - CopyOnWriteArrayList<Observer> observers
  - void observe(Observer)/removeObserver(Observer)   // sections attach on onShown, detach on onHidden
  - private void set(AppState next){ state=next; for(o:observers) handler.post(()->o.onState(next)); }

  NowPlaying  { String title; long positionMs, durationMs; PlayState state; String audioPreset; boolean subsOn; int subSize; }
  TvState     { PowerState power; int volume; boolean muted; String input; }
```

- **Snapshots are immutable**; a mutation builds a new `AppState` and swaps it. Observers
  get the whole snapshot (cheap — single owner, low frequency). This kills the class of
  race the current code hedges against with a wall of `volatile`.
- **The existing `TransferService.Listener` is folded in.** `onConnection`/`onStatus`/
  `onQueueChanged` become derived fields of `AppState`. Cast UI keeps working; it just
  reads `xfer` off the snapshot.

### Telemetry + acks → store updates

- **Now-playing telemetry** (TV → phone, via `signal` app-plane and/or `tvRemote`
  depending on which the protocol docs route it through) lands in `onMessage`, is parsed,
  and calls `store.updateNowPlaying(...)` on the main handler. The scrubber advances by a
  local interpolation timer between telemetry ticks (position + wall-clock delta), reset on
  each authoritative tick — standard now-playing mirror behavior.
- **Command acks** resolve **optimistic-vs-confirmed** UI:
  - *Optimistic*: volume nudges, D-pad, play/pause reflect immediately (they feel instant
    and are idempotent/cheap to correct).
  - *Confirmed*: power, input switch, app launch, and seek show a pending state until the
    ack (or the next telemetry tick) confirms; on `rejected` or timeout the store reverts
    to the last confirmed value and surfaces a transient error field.
  - Each command carries a correlation id; `ControlStore` keeps a small pending-command
    map keyed by id with a timeout (reuse the `Handler.postDelayed` timeout idiom already
    used for offer/accepted timeouts in `TransferService`).

---

## 4. Service / lifecycle strategy

### Recommendation: one service (reuse the hardened `TransferService`); control clients are **foreground-app-scoped**, not FGS-scoped.

Two distinct latency/battery regimes:

| Workload | Needs foreground service? | Connection lifetime |
|---|---|---|
| Active transfer / preparation / paused-recoverable / shared library | **Yes** (already) — long-running, user-invisible, must survive screen-off | Governed by existing `ServiceStartupPolicy` |
| Remote + now-playing (user is looking at the phone, tapping) | **No** | Bound-scoped: connect on bind/resume, drop on idle |

Key point: the remote must feel **instant while the app is open**, but there is **no reason
to hold a foreground service alive just to mirror now-playing or keep the remote warm** —
that would burn battery for a screen the user isn't looking at. So:

- **Keep the single `TransferService`.** Do not split a separate `ControlSession` service —
  that duplicates the binder, the reconnect machinery, the FGS promotion/retry, and the
  network-route observer for no benefit, and two `specialUse` FGS on one app invites
  Samsung/OEM background-kill heuristics.
- **`SignalClient` stays as-is** (already connects while the service lives; the service
  lives whenever the app is bound *or* a transfer keeps it started).
- **`TvRemoteClient` + telemetry subscription are gated on app-foreground**, not on the
  FGS `keepStarted` decision:
  - `MainActivity.onResume` → `service.onControlSurfaceForeground()` → `tvRemote.start()`,
    send `app-subscribe` for now-playing.
  - `MainActivity.onPause`/idle → `service.onControlSurfaceBackground()` → `tvRemote.stop()`
    (or a short linger, e.g. 30 s, so tab-flicks don't churn the pairing WS),
    `app-unsubscribe`.
  - This means: leave the app → remote link closes, FGS only persists if a transfer/library
    keeps it up (unchanged behavior). Reopen → remote reconnects in well under a second on
    LAN.
- **`ServiceStartupPolicy` is untouched.** Remote/now-playing deliberately do **not** add
  a new `keepStarted` reason — they are interactive-only. (If a future "keep controlling the
  TV with the screen off" feature is wanted, that is the point to add a `REMOTE_ACTIVE`
  reason with a user toggle; explicitly out of scope now to protect battery.)
- **Latency.** On LAN/tailscale the WS handshake is a few RTTs; gating on foreground with a
  30 s linger gives instant-feeling response without a persistent wake path. WoL covers the
  cold-TV case.

Net: the FGS keeps meaning exactly what it means today (a user-visible LAN media bridge),
which keeps the `specialUse` justification honest and the OEM background-kill risk flat.

---

## 5. Discovery

### Recommendation: manual TV IP in encrypted settings, seeded by an on-demand SSDP/DIAL scan. No always-on mDNS.

- The phone **already reaches the sender** via the user-configured `signal_hosts`
  (LAN + tailnet). That solves the *sender* plane; reuse it unchanged.
- The **TV** is a different device. For a single owner with a mostly-static TV IP (and a
  tailscale path), the right answer is the **same idiom the app already uses for signal
  hosts**: a validated, user-editable field in Settings (`TvEndpoint`, mirroring
  `SignalEndpointList`'s validate/normalize shape), stored via `SecureTokenStore`/prefs.
- To avoid making the user read the TV's IP off a menu, add a **one-shot discovery button**
  in Settings: an **SSDP `M-SEARCH`** (`ST: urn:dial-multiscreen-org:service:dial:1`) over
  a UDP `DatagramSocket` — the Samsung TV answers DIAL, and the `LOCATION` header yields the
  IP. Parse it, pre-fill the field, let the user confirm. This is pure `java.net`, no dep,
  and runs only when tapped.
- **Why not always-on mDNS/NSD.** `android.net.nsd` is framework (usable), but a
  persistent discovery loop is battery/complexity the single-user static-IP case does not
  justify, and tailscale addresses aren't mDNS-discoverable anyway. On-demand SSDP + manual
  entry + persisted IP is the pragmatic fit. (If the TV's DHCP lease churns often, revisit
  with a periodic re-resolve on connect failure.)
- The MAC address for WoL is captured at first successful pair (from the TV's device-info
  response) and stored alongside the token.

---

## 6. Dependency + build impact

### Dependencies: **none added.** This is a feature of the design, not a coincidence.

- WebSocket (both planes): reuse the extracted `WebSocketConnection` (no OkHttp — OkHttp is
  AndroidX-adjacent and would need `dx`-incompatible transitive deps).
- TLS for Samsung `wss`: framework `javax.net.ssl` (`SSLContext`, `SSLSocketFactory`,
  scoped `TrustManager`).
- Token encryption: framework `AndroidKeyStore` + `javax.crypto` (AES-GCM). **Explicitly
  not** `androidx.security:security-crypto` (unavailable).
- WoL + SSDP: framework `java.net.DatagramSocket`.
- JSON: `org.json` (already used throughout the service).

Keeping deps at zero is what preserves the dual build. Do not regress this.

### Both build paths stay green

- **Legacy `build-apk.sh` (aapt + dx):** the APK compile step globs
  `src/com/beanhouse/sender/*.java`, so new source files are picked up automatically. The
  **host-test block lists files explicitly** — every new pure-logic class that gets a host
  test (`WsFrameCodec` if extracted, `SecureTokenStore` policy bits, `TvEndpoint`,
  `WolPacket`, `SsdpResponseParser`, `NowPlayingInterpolator`, command-timeout policy) must
  be hand-added to **both** the `javac ... host-tests` list and the `java -cp ... Test` run
  list. Keep the running count comment (`"62 host tests passed"`) accurate.
- **Gradle path:** `sourceSets.main` already points at `../src`, `../res`, `../AndroidManifest.xml`,
  so new Java is compiled with no config change. `LegacyManifestShapeTask` asserts exact
  legacy manifest strings; **if the manifest changes** (see below) update the task's
  `check(...)`/`replaceFirst(...)` anchors in lockstep or the debug build fails by design.
- **Manifest changes needed:**
  - No new dangerous runtime permissions. WoL/SSDP/WS are all covered by existing
    `INTERNET` + `ACCESS_WIFI_STATE` + `ACCESS_NETWORK_STATE`.
  - `usesCleartextTraffic="true"` already present covers `ws://` (sender + TV 8001).
  - The `specialUse` FGS type + property string stay valid (no second service). If the
    justification text is edited, update the `replaceFirst` in `LegacyManifestShapeTask`.
- **R8 / minify keeps:** current rules keep `MainActivity`, `TransferService`,
  `TransferService$LocalBinder` because of reflective framework calls. The new clients are
  internal and non-reflective → R8 handles them. **Add keeps only where reflection or a
  system-invoked entry point exists**, e.g.:
  - if notification actions for the Remote are added and routed via `onStartCommand`
    actions (the existing pattern), no new keep is needed (the service is already kept);
  - the Keystore key alias and prefs keys are strings, not reflected types — no keep;
  - if a `TrustManager`/`SSLSocketFactory` is loaded by name anywhere, keep it (prefer
    direct construction to avoid the keep).
- **Signing / parity:** untouched — same tri-sign, same `legacy-stable-ids.txt` (new string
  resources, if any, get new stable IDs appended; prefer building UI text in code as today
  to avoid touching resource IDs at all).

---

## 7. Phased build order (lowest risk first)

Ordered so each phase ships independently and the riskiest thing (TV pairing/TLS) comes
after the app is already a working panel.

**Phase 0 — Transport extraction + navigation shell (zero functional change).**
- Extract `WebSocketConnection` from `SignalClient`; `SignalClient` becomes a thin subclass.
  Keep all existing signal host tests green.
- Introduce `ControlStore`; fold the existing `Listener` into it. Cast UI reads from the
  snapshot.
- Build the `MainActivity` shell + bottom nav + `Section` interface. Move current Cast UI
  verbatim into `CastSection`. Ship: identical behavior, new chrome. **Lowest risk.**

**Phase 1 — App-level remote over the existing sender WS.**
- Add app-command outbound + `app-command-ack` inbound on `SignalClient` (per
  `app-control-protocol`). Wire a first `RemoteSection` that drives app-plane actions
  (launch title, seek, play/pause). No new socket, no pairing. **Lowest-risk real feature.**

**Phase 2 — Now-playing surface (app-plane telemetry).**
- Subscribe/interpolate now-playing from the sender plane; build `NowPlayingSection`
  (title, scrubber, play/pause, presets, subtitle toggle+size). Optimistic/confirmed rules
  from §3. Depends on Phase 1's ack plumbing.

**Phase 3 — TV-level control (`TvRemoteClient`).**
- `WebSocketConnection` over `wss` with the scoped TrustManager; Samsung pairing handshake;
  `SecureTokenStore` (Keystore); `WolClient`; SSDP discovery + `TvEndpoint` settings.
  Extend `RemoteSection` quick actions (power/input/volume/D-pad) to the TV plane; extend
  `NowPlayingSection` if the TV plane carries richer telemetry than the app plane.
  **Highest risk** (TLS to a self-signed cert, on-screen pairing, cold-TV/WoL timing).

**Phase 4 — Settings consolidation + polish.**
- `SettingsSection`: signal hosts (moved), TV IP + re-pair + forget-token, diagnostics
  export (moved), connection-health readouts from `ConnectionState`. Trim any transitional
  scaffolding.

Rationale for the order: app-plane control reuses a socket that already exists and is
already hardened, so it carries almost no new failure surface; TV-plane pairing introduces
TLS trust, an interactive pairing gate, and cold-device timing — real risk that should land
on top of an already-shipping panel, not underneath it.

---

## 8. Module / class map (summary)

```
com.beanhouse.sender
├── MainActivity                     [modified] shell + nav + ServiceConnection + store observer
├── ui/
│   ├── Section (interface)          [new]
│   ├── RemoteSection                [new]  Phase 1/3
│   ├── NowPlayingSection            [new]  Phase 2/3
│   ├── CastSection                  [new]  Phase 0 (lifted from MainActivity)
│   └── SettingsSection              [new]  Phase 4
├── net/
│   ├── WebSocketConnection          [new]  Phase 0 (extracted from SignalClient)
│   ├── SignalClient                 [modified] app-command + telemetry types
│   ├── TvRemoteClient               [new]  Phase 3
│   ├── WolClient                    [new]  Phase 3
│   └── SsdpDiscovery                [new]  Phase 3
├── state/
│   ├── ControlStore                 [new]  Phase 0
│   ├── AppState / ConnectionState / NowPlaying / TvState  [new]
│   └── NowPlayingInterpolator       [new]  Phase 2   (host-tested)
├── security/
│   └── SecureTokenStore             [new]  Phase 3   (AndroidKeyStore AES-GCM)
├── config/
│   ├── SignalEndpointList           [existing]
│   └── TvEndpoint                   [new]  Phase 3   (validate/normalize, host-tested)
└── TransferService                  [modified] hosts both clients + store; lifecycle unchanged
```

Pure-logic classes marked *host-tested* are the ones to add to `build-apk.sh`'s two lists
and to cover with the existing lightweight `main()`-style test harness (matching the 62
current host tests). Everything touching Android framework types (clients, sections,
service) is validated on-device as today, not host-tested.

---

## 9. Open questions for the protocol docs (not decided here)

- Does now-playing telemetry ride the **app plane** (sender relays TV state) or the **TV
  plane** (`tvRemote` reads Tizen media state directly)? §3 supports either; the routing
  changes only where `onMessage` parses it. Resolve in `tv-control-protocol` /
  `app-control-protocol`.
- Samsung token lifetime / re-pair triggers (firmware updates can invalidate tokens) —
  `SecureTokenStore` must expose a clean "forget + re-pair" path (Phase 4 Settings).
- Whether any "control the TV with the phone screen off" use case is wanted later — if so,
  that is the one place §4's foreground-only rule gets a user-gated `REMOTE_ACTIVE` FGS
  reason; deliberately excluded now.
```
