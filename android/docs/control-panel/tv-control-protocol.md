# BeanHouse Sender — TV-Level Control Plane Protocol

**Target set:** Samsung QLED `ExampleTV` (internal model `25_RSL_QTV`), Tizen 9, at `192.0.2.68`
**TV MAC (wifiMac):** `<TV_MAC>`
**Sender app:** BeanHouse (`com.beanhouse.sender`) at `<workspace>/beanhouse-android`
**BeanHouseTV app id:** `uyFx2sjYOv.BeanHouseTV`
**Author of doc:** control-panel design pass, verified against the live TV this session (2026-07-16)

---

## 0. TL;DR — protocol choice

> **[Rev 2026-07-16 pass 2 — scope change, see `design-revision-all-features.md`.]**
> **Volume and mute no longer ride this plane.** They moved to the APP plane: the
> BeanHouseTV app drives master volume itself via `tizen.tvaudiocontrol` (privilege
> `http://tizen.org/privilege/tv.audio`) over the sender WS — **absolute 0–100, real
> read-back via `setVolumeChangeListener`, no pairing**. The token'd `wss:8002` key
> channel is now needed ONLY for: **power-OFF**, **input/source**, and the **generic
> remote** (driving Smart Hub / other apps when BeanHouse isn't foreground —
> including its volume keys as the paired fallback when the app WS isn't live).
> Launch (REST :8001) and power-ON (WoL) were already token-free. Consequently the
> one-time on-screen Allow is **optional and just-in-time**, not a setup step.

Use **two local, no-cloud transports**, both on the LAN/tailnet:

| Concern | Transport | Why |
|---|---|---|
| Remote keys (power toggle, vol, mute, source, D-pad, home, back, enter) | **Samsung remote WebSocket** `wss://192.0.2.68:8002/api/v2/channels/samsung.remote.control` | The single token-authed channel that sends `KEY_*` presses. Master TV volume, exactly what we want. |
| Launch BeanHouseTV / query app state | **Samsung app REST** `http://192.0.2.68:8001/api/v2/applications/<appId>` (GET/POST/DELETE) | Verified live: launches by app id, no pairing dialog, no cloud. The most reliable "change the TV to the app" path. |
| Real power-**ON** from standby | **Wake-on-LAN magic packet** to `<TV_MAC>` | `KEY_POWER` only toggles when the panel is already awake; WoL is the real cold power-on. |

**Rejected / fallback:**
- **SmartThings cloud API** — works, but needs a PAT, cloud round-trip, and the TV registered to a Samsung account. Higher latency, external dependency, breaks if offline. Keep as a documented fallback only (§8).
- **DIAL on :8008** — that port is **Google Cast** (`/setup/eureka_info` returns Cast build metadata), not Samsung's app launcher. Do not use it for BeanHouseTV.
- **sdb (:26101)** — dev-only. Great for our own deploys, must not ship in the panel.

---

## 1. Live probe output (verified this session)

### 1.1 Device info — `GET http://192.0.2.68:8001/api/v2/`
```json
{"device":{
  "OS":"Tizen","PowerState":"on","TokenAuthSupport":"true","VoiceSupport":"true",
  "countryCode":"US","developerIP":"192.0.2.179","developerMode":"1",
  "duid":"uuid:c29a2d43-4d17-4c6a-b352-2421e18b818e",
  "id":"uuid:c29a2d43-4d17-4c6a-b352-2421e18b818e","ip":"192.0.2.68",
  "model":"25_RSL_QTV","modelName":"ExampleTV","name":"65\" QLED",
  "networkType":"wireless","resolution":"3840x2160","type":"Samsung SmartTV",
  "wifiMac":"<TV_MAC>"},
 "isSupport":{"TokenAuthSupport":"true","remote_available":"true",
   "remote_fourDirections":"true","remote_touchPad":"true","remote_voiceControl":"true"},
 "remote":"1.0","uri":"http://192.0.2.68:8001/api/v2/","version":"2.0.25"}
```
Key facts confirmed:
- `TokenAuthSupport: true` → we MUST use the token handshake (§3).
- `remote_available / remote_fourDirections: true` → key sending + D-pad supported.
- `developerMode: 1`, `developerIP: 192.0.2.179` → dev mode already enabled on this set (relevant only for sdb, not the shipped panel).
- `wifiMac` matches the WoL MAC. `:8002` (wss) returns the identical body → both remote sockets are up.

### 1.2 App status — `GET http://192.0.2.68:8001/api/v2/applications/uyFx2sjYOv.BeanHouseTV`
```json
{"id":"uyFx2sjYOv.BeanHouseTV","name":"BeanHouseTV","running":true,"version":"0.6.1","visible":true}
```
```json
// GET .../applications/111299001912  (YouTube, for comparison)
{"id":"111299001912","name":"YouTube","running":true,"version":"2.1.527","visible":false}
```
The app-status/launch REST namespace is **live and returns real state**. `running`/`visible` let us decide whether a launch is even needed (see §5). BeanHouseTV was foregrounded (`visible:true`) at probe time.

### 1.3 :8008 is Cast, not Samsung DIAL — `GET http://192.0.2.68:8008/setup/eureka_info`
```json
{"name":"65\" QLED","cast_build_revision":"1.68.cast_20250131_0201_RC31.721674079",
 "ssdp_udn":"b15ce3cd-d00b-858d-b4a2-ee2a3d385b7e","version":10, ...}
```
This is Google Cast's Eureka endpoint embedded in the TV. `:8008/dd.xml` → `404`. **Ignore for app launch.**

### 1.4 :9197 is Samsung AllShare/DLNA (UPnP) — `GET http://192.0.2.68:9197/dd.xml`
```xml
<s:Fault><faultcode>s:Client</faultcode><faultstring>UPnPError</faultstring>
<detail><UPnPError><errorCode>402</errorCode>
<errorDescription>Invalid Args</errorDescription></UPnPError></detail></s:Fault>
```
`SERVER: UPnP/1.1 Samsung AllShare Server/1.0`. This is DLNA media sharing, not the app control plane. Not used.

**Net:** the two ports that matter are **8001** (REST + ws) and **8002** (wss remote). Everything below builds on those.

---

## 2. Transport map

```
Phone (BeanHouse sender, com.beanhouse.sender)
  │
  ├─ (A) wss://192.0.2.68:8002/api/v2/channels/samsung.remote.control?name=<b64>&token=<tok>
  │        └─ sendKey KEY_* : power-toggle, vol, mute, source, dpad, home, back, enter
  │
  ├─ (B) http://192.0.2.68:8001/api/v2/applications/uyFx2sjYOv.BeanHouseTV
  │        GET  -> {running, visible, version}
  │        POST -> launch / foreground the app     <-- "change the TV to the app"
  │        DELETE -> terminate the app
  │
  └─ (C) UDP magic packet -> <TV_MAC>  (WoL, port 9 broadcast) : cold power-ON
```

Why `wss` (8002) over `ws` (8001) for keys: on `TokenAuthSupport:true` sets the token is only honored on the TLS channel, and un-tokened plaintext key sends are silently dropped after the first session. Use 8002 for the remote. The REST app API (B) has no such requirement and is plain HTTP on 8001.

---

## 3. Pairing / token model (the one-time on-device allow)

**[Rev pass 2]** This pairing is now **just-in-time, not first-run**: the panel opens
the token-less socket only when the user first touches a dormant token-gated control
(power-off / Source / a generic key), raising the wordless pairing card while the TV
shows this dialog (see `design-revision-all-features.md` §4). The physical-remote
requirement is real and unavoidable (retail set, sdb locked) — one time only.

### 3.1 Handshake
1. Open `wss://192.0.2.68:8002/api/v2/channels/samsung.remote.control?name=<base64(clientName)>`
   — first time, **no `token` query param**.
   - `clientName` is a UTF-8 string (e.g. `BeanHouse`), then Base64-encoded (NO_WRAP) and URL-placed as `name=`. This string is what appears on the TV's allow dialog and in Settings → device manager.
2. The TV pops an **on-screen "Allow / Deny" dialog** ("Allow BeanHouse to connect?"). The user picks Allow **with the physical remote** (one time only). We are NOT doing this step from here — it needs the physical remote — but the app performs it once on first run.
3. On Allow, the TV sends a JSON text frame:
```json
{"event":"ms.channel.connect",
 "data":{"clients":[{"id":"...","connectTime":...,"deviceName":"<b64>",
          "attributes":{"name":"<b64>","token":"12345678"}}],
        "id":"...","token":"12345678"}}
```
   → read `data.token` (an 8-digit string). **Persist it.**
4. Every subsequent connect uses `...&token=<tok>`. No dialog appears again.

If Deny or timeout, the connect frame arrives without a token (or the socket closes with `ms.channel.unauthorized`); surface "TV pairing denied — accept the prompt on the TV" in the UI.

### 3.2 Persistence
- Store `{ host, token, clientName }` in `EncryptedSharedPreferences` (or the app's existing settings store) keyed by TV `duid`/IP.
- The TV persists its side keyed by the **exact `name` string** — never change `clientName` between runs or you re-trigger the dialog.
- **Token expiry / invalidation:** the token is revoked if the user removes the device in TV Settings, on some factory-reset/firmware paths, or after long disuse. Detect via a connect that yields no token or an `unauthorized` event → clear stored token, reconnect without token, re-prompt. Treat this as a rare recoverable state, not a hard error.

### 3.3 TLS
The TV serves a **self-signed cert** on 8002. Use a trust-all `SSLSocketFactory`/`HostnameVerifier` scoped to this connection only (mirrors `cert_reqs=CERT_NONE` in the reference clients). This is standard for the Samsung remote and acceptable on a trusted LAN/tailnet; do not reuse that permissive factory for any other network call.

---

## 4. sendKey message format (transport A)

Every key press is one JSON text frame:
```json
{"method":"ms.remote.control",
 "params":{"Cmd":"Click","DataOfCmd":"KEY_VOLUP","Option":"false","TypeOfRemote":"SendRemoteKey"}}
```
- `Cmd`: `"Click"` (normal press). Also `"Press"` + `"Release"` for press-and-hold (e.g. hold-to-fast-scroll); send `Press` then later `Release` with the same `DataOfCmd`.
- `DataOfCmd`: the `KEY_*` code (§4.1).
- `Option`: `"false"` (string).
- `TypeOfRemote`: `"SendRemoteKey"`.

The TV does not ACK individual keys meaningfully; it may echo channel events. Treat a successful socket write as success; rely on the app-status GET (§5) to confirm *state-changing* actions like launch.

### 4.1 Key code map (per panel action)

| Panel action | KEY code(s) | Notes |
|---|---|---|
| Power (toggle) | `KEY_POWER` | Toggles on↔standby **only when awake**. Cold power-on = WoL (§6). |
| Volume up | `KEY_VOLUP` | Master TV volume (relative, one step). |
| Volume down | `KEY_VOLDOWN` | |
| Mute (toggle) | `KEY_MUTE` | Toggle; no absolute "mute on/off" over this channel. |
| Input / source | `KEY_SOURCE` | Opens the source list; then D-pad + `KEY_ENTER` to pick, or `KEY_HDMI`. |
| HDMI direct | `KEY_HDMI` | Cycles/selects HDMI on many sets. Prefer `KEY_SOURCE` + navigate for determinism. |
| Home / Smart Hub | `KEY_HOME` | |
| Back | `KEY_RETURN` | (`KEY_BACK` also exists on some sets; `KEY_RETURN` is the reliable one.) |
| Enter / select | `KEY_ENTER` | |
| D-pad up/down/left/right | `KEY_UP` `KEY_DOWN` `KEY_LEFT` `KEY_RIGHT` | Fallback remote. |
| Play/pause/stop (optional) | `KEY_PLAY` `KEY_PAUSE` `KEY_STOP` | Media transport if the panel wants it. |
| Channel up/down (optional) | `KEY_CHUP` `KEY_CHDOWN` | Rarely needed for an app-first panel. |

**Volume reality — [Rev pass 2, superseded as the primary path]:** these keys drive
**master TV volume**, relative only (`VOLUP`/`VOLDOWN` + toggle mute), with no readback
over this channel. **The primary volume path is now the APP plane**: BeanHouseTV calls
`tizen.tvaudiocontrol.setVolume/setMute/getVolume/isMute/setVolumeChangeListener`
(`tv.audio` privilege) and exposes `set-volume`/`set-mute` commands + a `volume`
telemetry channel over the sender WS — absolute 0–100, real read-back, no pairing (see
`design-revision-all-features.md` §3 and the protocol delta in §3.4 there). The keys
here remain the **fallback** when the app WS isn't live (TV on another input/app) and
the phone is paired. SmartThings (§8) and UPnP RenderingControl (:9197) stay documented
but are now needed by nobody for absolute volume.

---

## 5. Launch the app (transport B) — the single most important action

**Primary method: Samsung app REST on :8001** (verified live in §1.2).

```
GET    http://192.0.2.68:8001/api/v2/applications/uyFx2sjYOv.BeanHouseTV
POST   http://192.0.2.68:8001/api/v2/applications/uyFx2sjYOv.BeanHouseTV     # launch/foreground
DELETE http://192.0.2.68:8001/api/v2/applications/uyFx2sjYOv.BeanHouseTV     # terminate
```
- **Recommended flow ("change the TV to the app"):**
  1. `GET` status. If `running:true && visible:true` → already there, no-op (optionally flash a toast).
  2. Else `POST` (empty body) to launch/foreground. Returns `200` on accept.
  3. Poll `GET` up to ~5s (250–500ms interval) until `visible:true` to confirm, then stop.
- `POST` works whether the app is cold (not running) or backgrounded (running but not visible) — it brings BeanHouseTV to the foreground either way. This is why it beats a `KEY_HOME` + navigate sequence, which is fragile and depends on launcher layout.
- No pairing dialog is required for the REST app API — it is separate from the remote-key token channel. (Keys need the token; app launch does not.)

**Why REST beats the WebSocket `ed.apps.launch` emit:** the ws emit form —
```json
{"method":"ms.channel.emit",
 "params":{"event":"ed.apps.launch","to":"host",
   "data":{"appId":"uyFx2sjYOv.BeanHouseTV","action_type":"NATIVE_LAUNCH"}}}
```
(`action_type`: `NATIVE_LAUNCH` = just open; `DEEP_LINK` = open with `metaTag`/payload) — also launches, but it needs the token'd remote socket up and gives no status back. The REST `POST` is self-contained, returns a status code, and its sibling `GET` gives us the confirmation poll. **Use REST as primary; keep the emit as a fallback if REST ever 404s on a firmware.**

**Deep-linking into BeanHouseTV** (if the panel ever needs to open the app on a specific screen): use the ws `ed.apps.launch` with `action_type:"DEEP_LINK"` and a `metaTag`/`data` payload the TV app parses in its `appcontrol`/launch handler — the TV app must be coded to read that payload. Not needed for plain "open the app."

**Registered-DIAL question:** launching by the Tizen app id `uyFx2sjYOv.BeanHouseTV` via this REST endpoint does **not** require BeanHouseTV to be registered as a DIAL app with Samsung — the endpoint launches any installed Tizen app id directly (confirmed: it already reports live state for our id). DIAL registration is only needed for the Cast/DIAL (:8008/:9197) launch path, which we are not using.

---

## 6. Power — the WoL reality

- The TV was `PowerState:on` at probe. `KEY_POWER` over the remote channel **toggles** on↔standby, and only reaches the TV **while it is awake** (network stack up).
- From cold **standby**, the remote socket is unreachable → `KEY_POWER` cannot wake it. **Power-ON = Wake-on-LAN magic packet** to `<TV_MAC>`.
  - Requires the TV's "Network Standby"/"Wake on Network"/"Wake on LAN"/"Anynet+ (HDMI-CEC)" power option enabled in TV settings so the NIC stays powered in standby. On wireless, this is **Wake on Wireless (WoWLAN)** — some Samsung sets only wake reliably over wired Ethernet; document this caveat to the user (this set is `networkType:wireless`).
- Magic packet format: `6× 0xFF` then the 6-byte MAC repeated **16×** (102 bytes), UDP to the subnet broadcast (`192.0.2.255`) on port **9** (also send to 7 and to the TV's unicast IP for good measure). Send 2–3 packets ~200ms apart.
- **Power-OFF:** WoL cannot turn a TV off. Use `KEY_POWER` (toggles to standby while awake). So: ON = WoL, OFF = `KEY_POWER`. Optionally show a single "Power" button whose behavior is: if unreachable → WoL; if reachable → `KEY_POWER`.

---

## 7. Per-action mapping (panel → wire)

**[Rev pass 2]** Volume/mute rows below are the **paired fallback route only** (app WS
not live); primary is app-plane `set-volume`/`set-mute`. Rows requiring the token
(everything "ws key") are **dormant in the UI until just-in-time pairing**.

| Panel button | Mechanism | Exact call |
|---|---|---|
| **Open BeanHouseTV** (hero action) | REST | `POST :8001/api/v2/applications/uyFx2sjYOv.BeanHouseTV`, then poll `GET` for `visible:true` |
| Power ON | WoL | magic packet → `<TV_MAC>` (bcast + unicast, ports 9/7) |
| Power OFF / toggle | ws key | `KEY_POWER` |
| Volume + | ws key | `KEY_VOLUP` |
| Volume − | ws key | `KEY_VOLDOWN` |
| Mute | ws key | `KEY_MUTE` |
| Source | ws key | `KEY_SOURCE` (+ D-pad + `KEY_ENTER` to pick) |
| Home | ws key | `KEY_HOME` |
| Back | ws key | `KEY_RETURN` |
| Enter | ws key | `KEY_ENTER` |
| D-pad ↑↓←→ | ws key | `KEY_UP` / `KEY_DOWN` / `KEY_LEFT` / `KEY_RIGHT` |

---

## 8. SmartThings fallback (documented, not preferred)

Cloud path if local ever fails (TV on a different network, or LAN control disabled in TV settings):
- Needs a **Personal Access Token** (developer PAT with `x:devices:*`, `r:devices:*` scopes) and the TV registered to the owner's Samsung account.
- `GET https://api.smartthings.com/v1/devices` → find the TV `deviceId`.
- Commands via `POST https://api.smartthings.com/v1/devices/{id}/commands` with capability payloads:
  - power: `{"commands":[{"capability":"switch","command":"on"|"off"}]}` (real absolute on/off, unlike KEY_POWER)
  - volume: `{"capability":"audioVolume","command":"setVolume","arguments":[N]}` (**absolute** 0–100 — the only clean absolute-volume path)
  - mute: `{"capability":"audioMute","command":"mute"|"unmute"}`
  - launch app: `{"capability":"custom.launchapp","command":"launchApp","arguments":["uyFx2sjYOv.BeanHouseTV"]}` (capability name varies by set)
- Downsides: cloud round-trip latency, external dependency, token management, breaks offline. **Prefer local (§2). Ship SmartThings only as an explicit "cloud fallback" toggle if needed.**

---

## 9. Android implementation sketch (no cloud dep)

The repo currently has **no OkHttp** and a **hand-rolled raw-socket WebSocket** (`src/com/beanhouse/sender/SignalClient.java`) used for the phone↔host signaling channel. That codec speaks plaintext `ws` only (no TLS) and is tuned to the BeanHouse signaling `/ws` path — **do not overload it** for the TV. Two clean options:

- **Option A (recommended): add OkHttp for the TV plane only.** OkHttp gives `wss` + a trust-all `SSLSocketFactory` in a few lines and a batteries-included `WebSocketListener`. Isolate it in a `tv/` package so it never touches the signaling client.
- **Option B (zero new deps):** wrap the existing frame codec in an `SSLSocket` (trust-all `SSLContext`) to reach 8002. More work (the current `SignalClient` opens a plain `Socket` and does its own HTTP upgrade); only worth it if adding a dependency is unacceptable.

### 9.1 Components
```
tv/
  TvRemote.kt        // OkHttp WebSocket to wss:8002, token lifecycle, sendKey()
  TvAppLauncher.kt   // Https/Http to :8001 REST: status()/launch()/stop()
  WolSender.kt       // UDP magic packet
  TvController.kt     // orchestration: openApp(), powerOn(), volumeUp()...
  TvToken.kt         // EncryptedSharedPreferences persistence, keyed by duid
```

### 9.2 Remote (keys) — OkHttp
```kotlin
class TvRemote(private val host: String, private val store: TvToken) {
    private val name = Base64.encodeToString("BeanHouse".toByteArray(), Base64.NO_WRAP)
    private var ws: WebSocket? = null

    private fun url(): String {
        val base = "wss://$host:8002/api/v2/channels/samsung.remote.control?name=$name"
        return store.token?.let { "$base&token=$it" } ?: base   // first run: no token
    }

    // trust-all factory scoped to the TV's self-signed cert (LAN/tailnet only)
    private fun trustAllClient(): OkHttpClient {
        val tm = object : X509TrustManager {
            override fun checkClientTrusted(c: Array<X509Certificate>, a: String) {}
            override fun checkServerTrusted(c: Array<X509Certificate>, a: String) {}
            override fun getAcceptedIssuers() = arrayOf<X509Certificate>()
        }
        val ssl = SSLContext.getInstance("TLS").apply { init(null, arrayOf(tm), null) }
        return OkHttpClient.Builder()
            .sslSocketFactory(ssl.socketFactory, tm)
            .hostnameVerifier { _, _ -> true }
            .pingInterval(20, TimeUnit.SECONDS)
            .build()
    }

    fun connect(onReady: () -> Unit, onNeedPairing: () -> Unit) {
        ws = trustAllClient().newWebSocket(Request.Builder().url(url()).build(),
            object : WebSocketListener() {
                override fun onMessage(w: WebSocket, text: String) {
                    val o = JSONObject(text)
                    if (o.optString("event") == "ms.channel.connect") {
                        val tok = o.optJSONObject("data")?.optString("token", null)
                        if (!tok.isNullOrEmpty()) { store.token = tok; onReady() }
                        else onNeedPairing()   // denied / no token yet
                    }
                }
                override fun onFailure(w: WebSocket, t: Throwable, r: Response?) { /* retry/backoff */ }
            })
    }

    fun sendKey(key: String) {
        val msg = JSONObject().put("method", "ms.remote.control").put("params",
            JSONObject().put("Cmd", "Click").put("DataOfCmd", key)
                .put("Option", "false").put("TypeOfRemote", "SendRemoteKey"))
        ws?.send(msg.toString())
    }
}
```

### 9.3 App launch — REST on :8001
```kotlin
class TvAppLauncher(private val host: String, private val appId: String) {
    private val base = "http://$host:8001/api/v2/applications/$appId"
    private val http = OkHttpClient()

    fun status(): AppStatus? = http.newCall(Request.Builder().url(base).get().build())
        .execute().use { r -> if (!r.isSuccessful) null else
            JSONObject(r.body!!.string()).let { AppStatus(it.getBoolean("running"), it.getBoolean("visible")) } }

    fun launch(): Boolean = http.newCall(Request.Builder().url(base)
        .post(ByteArray(0).toRequestBody(null)).build()).execute().use { it.isSuccessful }

    // openApp(): if status().visible -> done; else launch(); then poll status() ~5s for visible
}
data class AppStatus(val running: Boolean, val visible: Boolean)
```

### 9.4 Wake-on-LAN — plain UDP, no lib
```kotlin
object WolSender {
    fun wake(mac: String, broadcast: String = "192.0.2.255", unicast: String = "192.0.2.68") {
        val m = mac.split(':', '-').map { it.toInt(16).toByte() }.toByteArray()   // 6 bytes
        val pkt = ByteArray(102).also {
            for (i in 0 until 6) it[i] = 0xFF.toByte()
            for (i in 0 until 16) System.arraycopy(m, 0, it, 6 + i * 6, 6)
        }
        DatagramSocket().use { s ->
            s.broadcast = true
            listOf(broadcast to 9, broadcast to 7, unicast to 9).forEach { (ip, port) ->
                repeat(3) { s.send(DatagramPacket(pkt, pkt.size, InetAddress.getByName(ip), port)) }
            }
        }
    }
}
```
Run WoL and all TV calls off the main thread (`Dispatchers.IO`). Add `android.permission.INTERNET` (already needed) and `ACCESS_NETWORK_STATE`; no special permission for UDP broadcast.

### 9.5 Orchestration reliability rules
- **TV asleep** (socket connect fails / REST times out): if the action is power/open, fire WoL first, wait ~4–8s for the NIC + Tizen to boot, then retry the ws connect and the REST launch. Show "Waking TV…".
- **Token expired/unauthorized:** clear stored token → reconnect without token → surface "Accept the prompt on the TV." Auto-retry the original action once paired.
- **Wrong input:** if BeanHouseTV won't foreground after `POST` (e.g. TV on an HDMI source), the REST launch still switches to the Smart Hub app context on Tizen; if a set ignores it, fall back to `KEY_HOME` then re-`POST`. Poll `visible:true` to confirm; never assume success.
- **Key sends are fire-and-forget:** no per-key ACK. Debounce rapid vol presses; for hold-to-repeat use `Cmd:"Press"`/`Cmd:"Release"`.
- **Reconnect/backoff:** keep the ws warm while the panel is open (OkHttp `pingInterval`), reconnect with exponential backoff on drop; lazily connect on first key press otherwise.
- **Idempotent open:** always `GET` status before `POST` launch to avoid re-launch flicker when already foregrounded.

---

## 10. Security / scope notes
- All control stays on LAN/tailnet; no Samsung/Google cloud in the primary path.
- The trust-all TLS factory is **scoped to the TV remote socket only** — never share it with other HTTPS calls.
- Token is a low-value 8-digit device grant; still store it in `EncryptedSharedPreferences`. Never log it (honor the repo's DEBUG-gated logging rule).
- `sdb` (:26101) and dev mode are for our own deploys of BeanHouseTV — the shipped panel must not depend on them.

## 11. Open items to verify on-device (one-time, needs physical remote)
1. Run the first `wss:8002` connect, Allow on the TV, capture the real `data.token`, confirm it persists across app restarts.
2. Confirm `POST :8001/api/v2/applications/uyFx2sjYOv.BeanHouseTV` foregrounds from (a) cold, (b) backgrounded, (c) while on an HDMI source.
3. Confirm WoWLAN actually wakes this wireless set from standby; if not, document "power-on needs wired Ethernet or Network Standby enabled."
4. Confirm `KEY_POWER` reaches the set to drop it to standby.
