# BeanHouse Control Panel — UX & Interaction Design

**Deliverable:** complete UX design for the phone control panel that drives the Samsung TV
(TV-level: power, volume, mute, input, app launch via the Samsung remote WS API) and the
BeanHouseTV app on it (app-level: D-pad, transport, seek, open media, audio presets,
subtitles, screen nav via the shared room WebSocket), plus the existing
browse-phone-and-cast capability refit as a tab.

**Device & context:** owner's Samsung S24 Ultra. 6.8" 19.3:9 display, tall and heavy.
Used one-handed, from the couch, frequently in the dark, often mid-movie. This is a
single-user personal remote, not a product for strangers: we optimize for the owner's
muscle memory, not for discoverability by a first-time audience. That changes several
calls below (gesture-heavy, sparse labels, aggressive defaults).

> **[Rev 2026-07-16 pass 2 — read `design-revision-all-features.md` first.]**
> A revision pass overrides parts of this doc:
> - **TV-first identity**: tabs are now **Remote · BeanHouse · Cast** (Now Playing →
>   "BeanHouse", the app's secondary surface). The Remote tab is a *television* remote
>   in Apple-TV-Remote-style restraint: power small in the top corner, Source chip +
>   BeanHouse activity chip share a row, ONE button tier (Back, Home, play/pause, mute), skips off
>   the remote face, and a `⊡ ⊞ ⑫` mode strip morphing the pad region between
>   trackpad / D-pad / long-tail key grid. See revision §5 — it supersedes the §2.2
>   layout below (trackpad mechanics, haptics, latency budgets all still hold).
> - **Volume/mute moved to the app plane** (`tizen.tvaudiocontrol`): absolute 0–100,
>   real read-back, no pairing. §2.4's rail survives upgraded ("Rail v2", revision §3);
>   its relative-key wire text is superseded.
> - **Pairing is just-in-time and wordless** (revision §4): token-gated controls sit
>   dormant at 45%; touching one raises the diorama pairing card. §5.1's guided flow
>   becomes management/recovery only; §6's first-run wizard + gesture tutorial are CUT.
> - **Intuitive, not explanatory**: no tutorial copy anywhere; state shown, never
>   narrated. Where this doc narrates ("Waking TV… ~8 s" style is fine — that's state),
>   instructional copy is not.

**The bar:** noticeably nicer than the Samsung SmartThings remote and the physical
remote. SmartThings fails on: cold-start lag, no app-level awareness, mushy feedback,
volume buried, everything centered instead of thumb-anchored. The physical remote fails
on: no state, no scrubber, no presets, lost in the couch. We beat both by being
*instant, stateful, and tactile*.

---

## 0. Design principles (the four rules everything follows)

1. **Thumb-first, bottom-heavy.** On an S24 Ultra held one-handed, the comfortable
   thumb arc covers roughly the bottom 55% of the screen, biased to the holding side.
   Every control you press more than once per session lives in that arc. The top 40%
   of every screen is *display only* (state, art, titles) — glanceable, never tappable
   for anything frequent.

2. **Two control planes, one mental model.** The user never thinks "is this a Samsung
   API call or a WebSocket message?" The panel presents one remote. Internally: if the
   BeanHouse app is foreground on the TV, keys route over the room WS (lower latency,
   app-aware); otherwise they route over the Samsung remote API. The UI shows *which
   world the TV is in* (a single status chip), not which pipe a button uses.

3. **Optimistic hands, honest eyes.** Every press gives instant local feedback
   (haptic + visual press state, UI moves immediately). Every *stateful* control
   (volume level, play/pause, scrubber, preset, subtitle) then reconciles against
   confirmed TV state and visibly corrects if the TV disagrees. Fire-and-forget keys
   (D-pad, back) never show spinners — a remote that makes you wait is broken.

4. **Dark-first, dark-always.** The panel has one theme: near-black. It is a couch
   accessory to a dark-room screen. Max surface luminance is kept low (base `#0B0D10`
   family, matching the TV app's cozy dark), accents desaturated, no pure white text
   (use `#E8E4DC`-ish warm off-white). A "dim mode" drops the whole panel further
   when the player is active (see §7.6). No light theme. Ever.

---

## 1. Information architecture & navigation

### 1.1 Structure

Three primary destinations + one utility surface:

**[Rev pass 2]** Tab names/identity revised: `[ Remote ] [ BeanHouse ] [ Cast ]` —
Remote is the TV remote (default, the app's identity), BeanHouse is the app's
secondary surface (everything below about "Now Playing" applies to it, plus idle-state
app-route chips). Structure, swipe rules, mini-bar, and auto-switch behavior below
all still hold.

```
[ Remote ]   [ Now Playing ]   [ Cast ]        (bottom tab bar)
                                     (Settings/Connection: gear on Remote's top bar,
                                      opens as a full-screen push, not a tab)
```

**Bottom tab bar, not swipe-only, not a drawer.** Rationale:

- Tabs put switching *inside the thumb arc* (a top tab bar or hamburger would violate
  rule 1).
- Horizontal swipe between tabs is ALSO enabled (edge-to-edge pager), because on the
  couch a lazy swipe beats a precise tap — but swipe is the accelerator, tabs are the
  contract. Exception: the Remote tab's trackpad consumes horizontal gestures, so on
  Remote, tab-swipe only works from the tab bar itself and the top status strip (both
  outside the trackpad).
- Settings is not a tab: you touch it once a month. It hides behind the gear.

Tab bar spec: 64 dp tall + gesture-nav inset, icons + 11 sp labels, active tab in
accent amber, inactive at 45% off-white. The bar is always visible except when the
Now Playing screen enters dim mode (§7.6), where it fades to 25% and returns on any
touch.

### 1.2 Automatic tab behavior ("it appears when something's playing")

- When the room WS reports playback started (`playing` state from the TV), the app
  does **not** yank you to Now Playing if you're actively touching another tab.
  Instead:
  - If the app is foregrounded and idle (no touch in the last 8 s) → auto-switch to
    Now Playing with a 250 ms crossfade.
  - If the user is mid-interaction → the Now Playing tab icon gets a live "equalizer"
    micro-animation + a one-line snackbar: "Playing: <title> — tap to control".
  - If the panel app is *launched* while the TV is already playing → open directly on
    Now Playing. Launch-to-first-control must be < 800 ms perceived (render cached
    last-known state immediately, reconcile when the WS confirms).
- When playback ends, Now Playing collapses to its empty state (§5.6) and, after 20 s
  of no interaction, the app auto-returns to Remote.
- A **mini now-playing bar** (56 dp) docks directly above the tab bar on the Remote
  and Cast tabs whenever media is loaded on the TV: thumbnail, title, thin progress
  hairline, play/pause button (the one control worth duplicating). Tap anywhere else
  on it → Now Playing tab. This is the panel's version of the Spotify mini-player and
  it is what makes the app feel *aware*.

### 1.3 Global status strip

A single 32 dp strip at the very top of Remote and Cast (Now Playing integrates it
into its header):

```
● BeanHouse on Living Room TV                    ⚙
```

- The dot is the one truth-light: **green** = room WS live (app-level control),
  **amber** = TV reachable but BeanHouse not foreground (Samsung API only),
  **grey pulsing** = connecting, **red** = unreachable.
- Text states: "BeanHouse on <TV name>" / "<TV name> — TV controls only" /
  "Connecting…" / "TV asleep" / "Can't reach TV".
- Tapping the strip opens a small sheet with connection detail + quick actions
  (Wake TV, Launch BeanHouse, Reconnect, Open Settings). The strip is informational;
  the sheet is where fixing happens. Never make the user *find* Settings to recover.

---

## 2. The Remote screen (primary)

### 2.1 The D-pad vs. trackpad decision

**Recommendation: trackpad-primary with a real D-pad one toggle away — but not a
cheap "both modes" cop-out. The trackpad is the default and it is built to be better
than a D-pad; the D-pad exists because grids reward held-repeat.**

Reasoning, opinionated:

- Blind operation is the whole game. Eyes are on the TV. A D-pad cluster on glass
  demands aiming at four 48 dp targets you cannot feel — that's the SmartThings
  failure. A trackpad has ONE target: "anywhere in the big region", which is the only
  thing you can hit without looking.
- Swipe-anywhere maps perfectly to the TV app's spatial navigation (`spatial-navigation.js`
  focus model): swipe = one focus move, fling = repeated moves, tap = OK. Apple TV
  proved this model; SmartThings' touchpad mode fails only because it's laggy and
  haptic-dead — both fixable here because we own both ends of the wire.
- BUT: the library grid and long rails reward *held* repeat (hold-right to skim a
  rail). A trackpad does this with fling + hold-at-edge (see below), which most users
  never discover. Since this user is the owner/developer, we teach it once in
  first-run and keep a classic D-pad behind a toggle for grid-crawling moods.

**Mode toggle:** a small `⊞ / ⊡` chip at the trackpad's top-right corner flips
trackpad ⇄ D-pad. The choice persists. Both modes keep identical surrounding chrome
so nothing else moves.

### 2.2 Remote layout (trackpad mode)

S24 Ultra portrait, one-handed right-hand bias (mirrorable in Settings for left):

```
┌──────────────────────────────────────┐
│ ● BeanHouse on Living Room TV     ⚙ │  status strip (32dp, display-only)
│                                      │
│   ┌──────────────────────────────┐   │
│   │  ▶  Watch BeanHouse          │   │  HERO pill (§2.3) — top of thumb arc,
│   └──────────────────────────────┘   │  transforms by TV state
│                                      │
│  ┌─────────────────────────────┐ ┃   │
│  │                        ⊞    │ ┃   │
│  │                             │ ┃   │  TRACKPAD (~46% of screen height)
│  │        (swipe / tap)        │ ┃◄──┼─ VOLUME RAIL: full-height touch
│  │                             │ ┃   │  strip on the holding-side edge,
│  │                             │ ┃   │  28dp wide, always live (§2.4)
│  │                             │ ┃   │
│  └─────────────────────────────┘ ┃   │
│                                  ┃   │
│   ‹ BACK          ⌂ HOME         ┃   │  nav row (56dp targets)
│                                  ┃   │
│   ⏪10   ⏯︎ PLAY/PAUSE   10⏩      ┃   │  transport row (56dp; ⏯ is 72dp)
│                                  ┃   │
│  ⏻    🔇 MUTE    ⇄ INPUT    …    ┃   │  utility row (power far-left =
│                                      │  least-reachable = hardest to fat-finger)
│ ┌──────────────────────────────────┐ │
│ │ ▓ poster  Title…      ⏸        │ │  mini now-playing bar (when loaded)
│ └──────────────────────────────────┘ │
│   REMOTE      now playing     cast   │  tab bar
└──────────────────────────────────────┘
```

Layout rules:

- **Vertical order = frequency order, bottom-up.** Transport and nav are the most
  pressed → lowest. Trackpad center sits at the natural thumb resting point.
  Hero pill at the arc's top edge — reachable, but you press it once per session.
  Power lives in the *far corner of the least reachable row*: deliberate friction.
- All tappable targets ≥ 48 dp; transport/nav are 56 dp; play/pause 72 dp. Row gaps
  ≥ 12 dp so a dark-room thumb never straddles two actions.
- Labels under icons at 10 sp, 40% opacity — findable when you look, invisible when
  you don't.

### 2.3 The hero affordance: "put the TV on BeanHouse"

The single most-wanted action gets the single most prominent control, and it is
**state-morphing** — one pill, four faces:

| TV state | Pill face | Tap action |
|---|---|---|
| TV asleep/off | `⏻ Turn on & watch BeanHouse` (amber outline, gentle 3 s breathing glow) | Wake (WoL + Samsung power key), wait for boot, auto-launch BeanHouse, keep pill in progress state |
| TV on, other input/app | `▶ Watch BeanHouse` (filled amber, the only saturated element on screen) | Launch app via Samsung API; pill shows determinate-feel progress ("Launching…") until the room WS handshakes |
| BeanHouse foreground, idle | pill collapses to a quiet check chip: `✓ On BeanHouse` (ghost style, no fill) | Tap = no-op (chip, not button); long-press offers "Relaunch app" |
| Launch failed / timed out | `↻ Couldn't launch — try again` (red-amber) | Retry; second failure opens the connection sheet |

This is a *macro*, and it must feel like one confident action, not a script the user
babysits. The pill itself narrates progress ("Waking TV… ~8 s" → "Starting
BeanHouse…" → collapses to ✓ with a success haptic). No modal, no spinner overlay —
the rest of the remote stays usable throughout (volume works during boot).

**Why a pill up top and not a giant center button:** the trackpad owns the center
because navigation is the 100-times-a-night action; launching is once-a-night. Top of
the thumb arc is exactly right for once-a-night prominence.

### 2.4 Volume: a persistent edge rail

**[Rev pass 2 — Rail v2, see revision §3.]** Volume/mute now ride the APP plane via
`tizen.tvaudiocontrol`: **absolute 0–100 with real read-back, zero pairing**. Changes
to this section: (a) the rail at rest is *filled to the TV's confirmed level* (gold
fill + level head), and it moves live when volume changes from anywhere including the
physical remote; (b) the wire is absolute `set-volume {level}` / `set-mute {muted}` —
idempotent, coalescable — not relative key sends; (c) drag mapping stays relative
(unchanged, correct); (d) when BeanHouse isn't foreground the rail degrades honestly:
paired → relative-key chevron costume, unpaired → dormant. Everything else below
(taps, long-press ramps, double-tap mute, hardware rocker capture, overlay, drift
snap) survives with absolute semantics.

**Volume is the most-used TV-level control and it must never be more than a thumb
extension away, on every tab.** Design: a **volume rail** — a 28 dp-wide touch strip
running the full height of the content area on the holding-side edge (right by
default; mirrors in Settings).

Interaction model:

- **Slide** on the rail = continuous volume. Movement maps relatively (drag distance
  → volume delta, ~1 vol step per 24 dp), NOT absolutely — absolute mapping causes
  volume jumps when your thumb lands. While sliding, a large transient overlay shows
  `VOL 14 ▁▂▃▄` near the thumb; detent haptic tick every step, a firmer tick every 5.
- **Tap** top half of the rail = +1, bottom half = −1 (physical-rocker muscle memory).
- **Long-press** bottom = ramp down continuously; top = ramp up (with accelerating
  haptic ticks — you can *feel* the rate).
- **Double-tap** anywhere on rail = mute toggle (instant, with a distinct "thunk"
  haptic and the overlay showing `MUTED ⃠`). The explicit Mute button remains for
  the discoverable path.
- Visual: at rest the rail is a barely-there 2 dp luminous hairline with a position
  dot (last-known TV volume). On touch it blooms to a full slider. In the dark it
  reads as "the glowing edge is volume" — a signature detail.
- **Hardware keys:** while the panel is foreground, the phone's physical volume
  rocker drives *TV* volume (with the same overlay), not media volume. This is the
  single biggest "feels like a real remote" win on a phone with a physical rocker —
  you can change TV volume with the screen off in your pocket... acceptable because
  it only applies while the app is foreground.
- Volume state reconciliation: the rail dot always shows *confirmed* TV volume; the
  bloom slider shows *optimistic* position while dragging; if confirmation drifts
  > 2 steps from optimistic, the dot visibly snaps and a soft failure haptic fires.

Mute is stateful: the Mute button and rail show a persistent muted treatment
(rail hairline turns dashed) until the TV confirms unmute.

### 2.5 Trackpad interaction model (the premium part)

The trackpad is a rounded-rect region (~46% screen height, full width minus the
volume rail) with a faint dot-grid texture so it reads as "touch surface", not
"empty space".

| Gesture | Action | Feedback |
|---|---|---|
| Tap | OK / Select | Sharp click haptic; a brief radial glow at touch point |
| Swipe (≥ 24 dp, any direction, released) | One focus move in that direction | Tick haptic on *send*; a directional streak animation ghosting the swipe |
| Fling (fast swipe) | 3 focus moves in that direction, spaced 80 ms | Three descending ticks |
| Swipe and **hold at edge** | Key repeat in that direction at 150 ms → accelerating to 80 ms | Continuous soft ticks matching repeat rate; streak stays lit |
| Two-finger tap | BACK | Distinct double-click haptic (BACK deserves its own feel; also has the button) |
| Long-press (600 ms, no move) | Context/OK-hold (maps to TV long-OK if the app uses it; else no-op) | Heavy press haptic |

Rules:

- **Latency budget: touch-up → WS frame out in < 30 ms; no animation may delay the
  send.** The streak animation plays *after* dispatch. This is rule 3 in action —
  the TV focus ring is the real feedback; phone effects are garnish.
- Swipes are recognized on a low threshold and are *direction-locked at 8 dp* — a
  couch swipe is sloppy and diagonal; snap it to the dominant axis.
- No cursor, no pointer mode. The TV app is a spatial-focus app; a mouse pointer is
  the wrong model and Samsung's pointer mode is exactly what makes SmartThings feel
  drunk.
- Key routing: when the room WS is live, D-pad/OK/back go over it (app-level focus).
  When BeanHouse isn't foreground (amber state), the same gestures route via the
  Samsung remote API so the trackpad still drives the Tizen home screen and other
  apps. Identical gestures, both worlds — the user never re-learns.

### 2.6 D-pad mode (the toggle alternative)

Swapping the trackpad region for a classic cluster, same footprint:

```
┌─────────────────────────────┐
│            ▲            ⊡  │
│       ◀   (OK)   ▶          │   OK: 88dp center disc
│            ▼                │   arrows: 64dp wedges, generous gaps
└─────────────────────────────┘
```

- Arrows support hold-to-repeat (same 150→80 ms curve, same haptic ticks).
- The wedges are drawn as one continuous ring around OK (Apple-TV-remote style) so
  edge-of-wedge presses can't miss into dead space.
- Everything outside the region is identical to trackpad mode.

### 2.7 Remaining Remote controls

**[Rev pass 2]** Layout supersessions (revision §5): power moves to a small top-corner
button (Apple Control Center position — friction by placement, not rules); Input
becomes the first-class **Source chip** next to the activity chip; the `…` overflow is
replaced by the `⑫` Keys face of the pad-region mode strip (numbers, channel, colored
keys, Tools/Info/Guide/Exit); ⏪10/10⏩ leave the Remote face (they live on the
BeanHouse tab + mini bar). Power-OFF, Source, and all Samsung-key routes are
**dormant (45%) until paired**; touching a dormant control raises the just-in-time
pairing card. Semantics below (power undo chip, never-blind-cycle inputs, HOME always
Samsung) still hold.

- **BACK / HOME row:** BACK maps to app-level back when WS live (screen nav within
  BeanHouse), else Samsung RETURN. HOME is *always* Samsung HOME (leaves the app —
  make it deliberate: 56 dp but placed center, and it asks nothing; it's not
  destructive, relaunch is one hero-tap away).
- **Transport row on Remote (not just Now Playing):** ⏪10 / ⏯ / 10⏩ because
  pausing must never require a tab switch. These route app-level when playing in
  BeanHouse, else Samsung media keys (works for other TV apps too — free win).
- **Input `⇄`:** opens a bottom sheet listing inputs (HDMI1 "PC", HDMI2, TV, ...,
  names editable in Settings), current one checked. Never cycle blindly — cycling
  inputs is the physical remote's worst behavior.
- **`…` overflow:** rarely-used Samsung keys (channel up/down, numbers, settings
  key) in a bottom sheet. They exist; they don't cost layout.
- **Power `⏻`:** single tap when TV is on = confirm-free power off *if nothing is
  playing*; if media is playing, a 2 s inline undo chip appears first ("Turning
  off — Undo"). When TV is off, power = wake (same as hero). Long-press = force
  power toggle, no guard.

---

## 3. The Now Playing screen

The live mirror of the TV. This screen is why the panel beats every remote in the
house: the physical remote cannot show you *where you are in the movie* or fix
"SFX loud, voices quiet" in one tap.

### 3.1 Layout

```
┌──────────────────────────────────────┐
│ ● Living Room TV            ⚙       │
│                                      │
│      ┌────────────────────┐          │
│      │                    │          │   Poster / video thumb
│      │    (poster art)    │          │   (display only, dims in dim mode)
│      │                    │          │
│      └────────────────────┘          │
│        The Iron Giant                │   Title (1 line, marquee if long)
│        1:23:07 · 1999 · file badge   │   Meta line, 60% opacity
│                                      │
│  0:41:23 ────────●───────── 1:23:07  │   SCRUBBER (§3.2) — the centerpiece
│                                      │
│      ⏪10        ⏯          10⏩      │   transport (⏯ 80dp, skips 60dp)
│                                      │
│  ┌ AUDIO ──────────────────────────┐ │
│  │ (Off) (Dialogue+) (Night) (Norm)│ │   segmented preset picker (§3.3)
│  └─────────────────────────────────┘ │
│  ┌ SUBTITLES ──────────────────────┐ │
│  │  [ ON ● ]      size  A− ▪ A+   │ │   subtitle row (§3.4)
│  └─────────────────────────────────┘ │
│                                      │
│  Next up: Episode 5 — “...”    ▶    │   next-up row (§3.5, when queue exists)
│                                      │
│   remote      NOW PLAYING     cast   │
└──────────────────────────────────────┘
```

Bottom-up frequency again: scrubber and transport in prime thumb territory,
poster/meta up top as glanceable state. Audio/subtitle groups are labeled cards so
the two stateful clusters read as *settings that persist*, distinct from momentary
transport buttons.

### 3.2 The scrubber (do this properly or not at all)

A real scrubber, not a progress bar with delusions:

- **Track:** full-width, 4 dp line at rest with a 12 dp visual thumb; the touch
  target is the full 56 dp band around it. Elapsed side in amber, remaining in 20%
  white. Position/duration timestamps at the ends, tabular figures so they don't
  jitter.
- **Live position:** advances locally at 1 s ticks between WS state updates
  (interpolated — never wait for the TV to animate time). WS position updates
  re-sync silently unless drift > 2 s, in which case the thumb glides (200 ms) to
  the confirmed spot.
- **Drag to seek:** on touch-down, haptic grip tick; the time readout enlarges above
  the thumb (`0:47:12`, plus a delta chip `+5:49`). **Vertical-drag precision
  gears** (the YouTube/iOS model): drag up while scrubbing to switch from full-speed
  to ½ then fine (¼ screen-width = whole file → ~10 min → ~1 min per width), gear
  changes announced by a firm haptic + label ("Fine seeking"). Couch seeking is
  usually "back 20 seconds, I missed a line" — fine gear matters.
- **Commit on release, preview during drag.** While dragging we do NOT spam seeks;
  on release, send one seek command. Optimistic: the bar stays where released, state
  chip on thumb shows a subtle ring until the TV confirms position (normally
  < 500 ms); on confirm the ring pops with a success tick; on failure the thumb
  glides back and a soft error haptic fires.
- **Skip buttons:** ⏪10 / 10⏩ with press-and-hold repeat (accelerating: 10 s per
  tick, then 30 s ticks after 5 repeats). Every tick = one haptic + a floating
  `−0:30` accumulator chip so held-skips read as one gesture with a running total.
- **Double-tap gesture on the poster area:** left half = −10 s, right half = +10 s
  (the muscle memory every video app has installed). Poster is otherwise inert, so
  this is free.

### 3.3 Audio preset picker

The "SFX loud, voices quiet" fix — the newest feature gets first-class placement,
not a submenu.

- **Segmented control, 4 segments: `Off · Dialogue+ · Night · Normalize`.**
  Full names on TV; short labels here (48 dp tall, equal widths). One tap switches;
  selection is exclusive.
- Selected segment fills amber with a 150 ms slide of the selection pill between
  segments; haptic: medium click.
- Optimistic + confirm: the pill moves instantly; a hairline underline pulses until
  the TV acks the preset change; on failure the pill slides back (error haptic) and
  a snackbar names the failure ("TV didn't apply Night Mode").
- **Long-press a segment** → tooltip sheet explaining what it does ("Night: compresses
  loud effects, keeps dialogue level — for late-night viewing") with any tunables the
  TV exposes later (e.g. boost amount slider). Design the sheet now; ship it when
  tunables exist.
- Preset persists per the TV's own rules; the picker always renders *confirmed* TV
  state on entry (never a stale local guess).
- When nothing is playing, the card stays visible but disabled at 35% — it teaches
  that presets are a playback-scoped control.

### 3.4 Subtitles: toggle + size

One card, two controls:

- **Toggle:** a proper 56 dp switch labeled with the active track when on
  ("ON · English (SRT)"). Tap toggles; long-press opens the track picker sheet
  (embedded tracks + external SRTs the TV knows about, matching `inspectTracks`
  inventory). Toggling is optimistic with confirm-underline like presets.
- **Size:** `A− ▪ A+` stepper, 5 steps (matching the TV's subtitle-render size
  scale). Each tap steps size on the TV *live* — the feedback is the TV itself
  (subtitles visibly grow), so the phone only needs the step haptic and a dot-scale
  indicator (▪▪▪▫▫). No preview text on the phone; the 10-ft screen is the preview.
- Future-proofed row end: a `⋯` that opens delay adjustment (the TV already tracks
  `subtitleDelayMs`) — spec: ±250 ms steps, hold to repeat, "0 ms" reset chip.

### 3.5 Next-up

- Visible only when the TV reports a queue/next item: single row with thumb, title,
  and a `▶` that plays it now. Long-press → "Play next / Remove from queue" (if the
  TV grows queue editing; until then just Play).
- In the last 3 minutes of the current item, the row elevates: thicker, with a
  countdown ("Next in 2:14 — Episode 5"). Tap `▶` to jump early; a `✕` dismisses
  autoplay for this transition (sends the cancel to the TV).

### 3.6 States

- **Playing:** full layout as above; ⏯ shows pause glyph.
- **Paused:** poster brightens slightly, ⏯ shows play, a quiet "Paused" chip on the
  poster; scrubber thumb pulses very slowly (breathing) — the screen visibly waits.
- **Buffering/preparing (TV-side):** scrubber shows an indeterminate shimmer on the
  elapsed edge; transport stays enabled (commands queue).
- **Nothing playing (empty state):** see §7.3 — this screen never shows a bare
  spinner or a sad empty void.

---

## 4. The Cast screen (browse phone → send to TV)

The existing sender capability (queue, preparation, transfer states from
`TransferService` / `PreparationState` / `QueueRow*` policies) refit as one tab.
Design goal: casting should feel like *flicking* a video at the TV, with the queue
machinery visible only when it's actually working on something.

### 4.1 Layout

```
┌──────────────────────────────────────┐
│ ● BeanHouse on Living Room TV     ⚙ │
│  Phone videos                 🔍  ⋮  │   header: search, sort/filter
│ ┌───────┐ ┌───────┐ ┌───────┐        │
│ │ thumb │ │ thumb │ │ thumb │        │   3-col grid of phone videos
│ │ 12:04 │ │ 1:32:… │ │ 04:11 │      │   duration badge, compat badge
│ └───────┘ └───────┘ └───────┘        │   (§4.2)
│    …scrolls…                         │
│                                      │
│ ┌ SENDING ────────────────────────┐  │   active-work card, appears only
│ │ ▓ Movie.mkv  → transcoding 42%  │  │   when queue is non-empty; tap to
│ │ ━━━━━━━━━╍╍╍╍  ~18 min left  ⏸ ✕│  │   expand full queue sheet
│ └─────────────────────────────────┘  │
│ ┌ mini now-playing bar ───────────┐  │
│   remote      now playing    CAST    │
└──────────────────────────────────────┘
```

### 4.2 Interaction model

- **Tap a video → action sheet**, not instant send (sending is heavyweight —
  possibly a transcode — so one confirm beat is correct):
  `▶ Play on TV now` (hero action, big) · `+ Add to TV queue` · `ⓘ Details`.
  The sheet shows the compat verdict up front: "Plays directly" / "Needs quick remux
  (~1 min)" / "Needs conversion (~25 min)" — derived from `MediaCompatibility`.
  Honesty about cost *before* commitment is what makes casting trustworthy.
- **Long-press a grid item = instant "Play on TV now"** (owner shortcut, skips the
  sheet), with a fling-up animation of the thumbnail toward the status strip and a
  success haptic. This is the "flick it at the TV" moment — invest in this 400 ms
  animation; it's the tab's signature.
- **Compat badges on tiles:** tiny corner glyph — nothing (direct play), `≈` (remux),
  `⟳` (transcode). Muted, informative, not alarming.
- **The SENDING card** is the only queue UI at rest: current item, phase
  (analyzing / remuxing / transcoding / sending / ready), progress, ETA, pause/cancel.
  Tap expands a bottom sheet with the full queue (reorder by drag handle, per-item
  cancel, retry-with-history per `RetryHistoryPolicy`). Progress arrives over the
  WS/prepare status; render ETA honestly ("~18 min") and *never* freeze a bar —
  if no update for > 10 s show "still working…" shimmer rather than a stuck
  percentage.
- **Search/sort:** search filters filename; sort by date (default), size, duration.
  Folders/albums as a filter chip row (Camera, Downloads, Movies…), not a tree —
  phone media browsing should feel like Photos, not Files.
- When the TV is unreachable, the grid stays browsable; send actions become
  "Queue for when TV connects" with the offline chip — never dead-end the tab.

---

## 5. Connection & Settings

Full-screen push from the gear. Sections, in order:

### 5.1 TV & pairing

**[Rev pass 2]** This section is now **management + recovery only** — pairing itself
happens just-in-time via the wordless diorama card when a dormant control is first
touched (revision §4). The guided flow below is retired as a first-run/setup path; its
step 3 error handling (deny/timeout/device-blocked copy incl. the Device Connection
Manager path) survives inside Settings › Full TV remote as collapsed recovery rows.
The Settings row grammar: `Full TV remote · ○` (hollow dot = not paired, filled sage =
paired, hollow + amber ring = needs re-pair) with `Re-pair` / `Forget this TV`.

- **TV card:** name, model, IP/host, two paired-plane statuses:
  `Samsung remote: Paired ✓` and `BeanHouse link: Connected ✓ (room BQ7X2K)`.
- **Pair Samsung remote (first run or re-pair):** guided inline flow, not a wizard
  maze:
  1. Panel discovers TVs (SSDP/mDNS) → list with model names; or manual IP entry.
  2. On select: "Look at your TV — allow *BeanHouse Remote*." with an illustration
     of the Samsung allow-dialog. The panel sends the pairing request; the TV shows
     its native Allow prompt.
  3. On allow: token stored (encrypted prefs), card flips to Paired with a success
     haptic. On deny/timeout: "The TV said no or timed out — make sure the TV is on
     and try again", retry button. On "device blocked": link to the TV's Device
     Connection Manager path spelled out ("TV Settings → General → External Device
     Manager → Device Connection Manager").
- **BeanHouse link:** shows the signaling server host and room code; "Re-link" runs
  the room handshake again. Advanced: server URL override.

### 5.2 Network route

- **Route selector: `Auto (recommended) · LAN only · Tailscale only`.** Auto probes
  LAN first (mDNS/known IP, ~1 s timeout), falls back to the tailnet hostname.
  The active route is always displayed ("via LAN, 3 ms" / "via Tailscale, 41 ms")
  because the user *will* debug this someday and the panel should answer before
  being asked.
- Wake-on-LAN needs L2; when on Tailscale-only, the Wake button explains its
  degraded path ("Waking over Tailscale via the desktop helper" or "Wake unavailable
  remotely — TV must be on standby network").

### 5.3 Behavior

- Hand preference (mirrors volume rail + layout bias) · Trackpad/D-pad default ·
  Haptic strength (Off/Low/Default/High) · Hardware volume keys control TV
  (on/off) · Auto-switch to Now Playing (on/off) · Dim mode during playback
  (on/off) · Input names editor.

### 5.4 Diagnostics

- Live status: WS round-trip time, last TV state timestamp, Samsung API reachability,
  reconnect counters. "Copy diagnostics" for bug-hunting. Log level toggle
  (DEBUG-gated, off by default, matching house logging rules).

---

## 6. First-run experience

**[Rev pass 2 — this section is CUT.]** There is no first-run flow. TV config
pre-fills from the sender app's existing setup; pairing is just-in-time; the gesture
tutorial is deleted (intuitive-not-explanatory bar — the trackpad's texture, the
status strip, and instant TV feedback are the teaching, per the Apple TV Remote
precedent). Cold install lands directly on the Remote tab; if the TV is off, the
activity chip already wears its wake face. Retained below for the illustration assets
(step 2's art is reused by the pairing card) and as history.

One screen per concept, skippable never (it's 30 seconds), owner-toned:

1. **Find your TV.** Auto-discovery list → pick "Living Room TV". (If the room WS
   config already exists from the sender app's prior setup, pre-fill everything and
   compress steps 1–2 into a confirmation card.)
2. **Allow on the TV.** The Samsung allow-dialog step from §5.1, with the
   illustration. This is the only step that can stall — give it a big honest state
   ("Waiting for you to press Allow on the TV…").
3. **Teach the three gestures.** A live trackpad demo: "Swipe to move · Tap to
   select · Hold at the edge to skim". Plus one line: "Slide the glowing edge for
   volume." Interactive — each gesture lights up as performed, with its haptic.
   This 10-second rehearsal is what makes trackpad-primary safe.
4. Land on Remote with the hero pill glowing. If the TV is off, the pill already
   reads "Turn on & watch BeanHouse" — first-run ends at the exact button the user
   installed the app to press.

---

## 7. Cross-cutting behavior

### 7.1 Haptics map (a remote must feel tactile)

All via `VibrationEffect` predefined/composed primitives; every haptic fires on
touch-down or gesture-commit, never delayed by animation or network:

| Event | Haptic |
|---|---|
| Trackpad tap (OK), button press | `CLICK` (crisp) |
| Swipe committed / focus tick / repeat tick | `TICK` (light), repeats match key-repeat rate |
| Volume step | `TICK`; every 5th step `CLICK` |
| Mute toggle, power, preset change | `HEAVY_CLICK` ("thunk" — state-changing actions feel heavier) |
| Scrubber grip / gear change | `CLICK` / `HEAVY_CLICK` |
| Success (launch complete, cast accepted, confirm after seek) | double-tick rising (compose: TICK + 40 ms + CLICK) |
| Failure / rejection / drift-correction | `LOW_TICK` ×2 (a dull buzz, clearly "no") |
| BACK (two-finger tap or button) | compose: CLICK + 30 ms + TICK (its own signature) |

Principle: *frequency-proportional weight* — the most common events get the lightest
haptics so an evening of browsing doesn't feel like holding a joy-buzzer, while rare
state changes feel substantial.

### 7.2 Optimistic vs. confirmed state (the honesty contract)

Three classes of control:

1. **Fire-and-forget** (D-pad, OK, back, home, skips): instant haptic + press visual,
   no pending state, no spinner ever. Failure surfaces only via the status strip
   (if the pipe is actually down, the strip already said so before you pressed).
2. **Stateful-fast** (play/pause, mute, volume, preset, subtitle toggle/size): UI
   flips immediately; a subtle pending treatment (hairline pulse under the control)
   until TV ack (target < 500 ms so the pulse is usually subliminal); on nack or
   3 s timeout, the control visibly reverts with the failure haptic + one-line
   snackbar naming what failed. Never leave the UI showing a state the TV denied.
3. **Macros** (wake+launch, cast/prepare): long-running, so they narrate — inline
   progress text inside the control that owns them (hero pill, SENDING card),
   never a blocking overlay. Everything else stays interactive.

Position/volume reconciliation: interpolate locally, resync silently on small drift,
animate the correction on large drift (§2.4, §3.2). The corrections being *visible
but rare* is what builds trust in the mirror.

### 7.3 Degraded-state ladder (asleep / unreachable / idle)

The panel is never blank and never modal about problems. One ladder, consistent
everywhere:

| State | Status strip | Remote tab | Now Playing tab | Cast tab |
|---|---|---|---|---|
| All good, app live | green · "BeanHouse on TV" | full | live mirror | full |
| TV on, app not foreground | amber · "TV controls only" | full (keys via Samsung API); hero = "Watch BeanHouse" | empty state: poster placeholder + "Nothing playing in BeanHouse" + [Watch BeanHouse] button | full; send actions auto-launch app first (macro narrates: "Starting BeanHouse… then playing") |
| TV asleep | grey · "TV asleep" | controls at 35%, disabled EXCEPT hero = "Turn on & watch BeanHouse" and power; trackpad shows a moon glyph watermark | empty: "TV is asleep" + [Wake TV] | browsable; send = "Wake & play" macro |
| TV unreachable | red · "Can't reach TV" | disabled + inline card: "Can't reach Living Room TV — [Retry] [Check connection]" (opens §5 sheet); shows current route attempts ("Tried LAN… trying Tailscale…") | same card | browsable; send queues offline |
| Panel reconnecting (WS drop mid-session) | grey pulsing | fully usable — keys fall back to Samsung API transparently; if both pipes down, buttons give the failure haptic on press | freezes last state with a "reconnecting" shimmer on the scrubber, transport disabled after 5 s | queue paused chip |

Reconnect policy (phone side): exponential 750 ms → 10 s with jitter, reset after
30 s stable — match the Android sender's `ReconnectBackoff` discipline, not the TV's
naive 2.5 s loop. Reconnects are silent unless > 5 s, at which point the strip
communicates; never toast on routine blips.

"Nothing playing" (green state, app on home rails): Now Playing shows recent/resume
items *from the TV's continue-watching data* if the WS exposes it — "On the TV:
Home · Continue watching: The Iron Giant (41 min left) [▶ Resume]". That turns the
empty state into the second-best screen in the app. If no data: cozy placeholder
(the BeanHouse cat art at 20% + "Nothing playing — pick something on the TV, or
cast from your phone → [Go to Cast]").

### 7.4 Accessibility & one-handed rules

- Minimum target 48 dp, primary controls 56–88 dp; ≥ 12 dp gutters between adjacent
  destructive/non-destructive pairs; power isolated by position.
- Everything frequent within the bottom-55% thumb arc; hand-mirroring flips the
  volume rail, hero-pill alignment, and the transport bias.
- Full TalkBack pass: trackpad exposes explicit accessibility actions (Move up/down/
  left/right, Select) so gesture nav degrades gracefully; scrubber implements
  seek-bar semantics with 10 s increments; all state (muted, preset, connection) in
  content descriptions.
- Text ≥ 11 sp; state colors always paired with a shape/label change (the status dot
  also changes glyph: ●/◐/○/✕) — never color-only.
- All haptics duplicated by visuals; all visuals meaningful without haptics (silent
  mode couch use).

### 7.5 Gesture shortcuts (accelerators, never the only path)

- Volume rail slide/double-tap (§2.4) — buttons still exist.
- Two-finger tap = BACK anywhere on the trackpad (§2.5).
- Double-tap poster halves = ±10 s (§3.2).
- Long-press grid tile = instant cast (§4.2).
- Swipe between tabs (§1.1).
- Long-press hero pill = alternate action (relaunch / launch-without-wake).
- **Deliberately rejected:** shake gestures, edge-squeeze, "draw a Z to open
  settings"-style novelty, and phone-as-air-mouse. Every accelerator above shadows
  a visible control; nothing is gesture-only.

### 7.6 Dim mode (couch, lights off, movie running)

When Now Playing is foreground, playback is active, and the phone is untouched for
10 s: the panel drops to ~35% luminance (art nearly black, controls as faint
outlines, scrubber hairline stays faintly live), tab bar fades to 25%. Any touch
restores instantly (first touch also *acts* — no "wake tap" that swallows input; the
restored frame renders in < 100 ms so the acting-touch never feels risky, and
targets are big enough that a dim-state press is safe). Screen stays on (FLAG_KEEP_SCREEN_ON)
while Now Playing is foreground and playing — a remote that auto-locks mid-movie is
a remote you throw. AOD-adjacent battery cost is acceptable; add a Settings opt-out.

---

## 8. Visual language (brief, to anchor implementation)

- **Palette:** base `#0B0D10`, raised surfaces `#14171C`, hairlines `#262B33`,
  text `#E8E4DC` (primary) / 60% / 40%, accent **amber `#E8A33D`** (matches the
  cozy BeanHouse TV identity), success `#7FB069`, error `#C6524A` (both desaturated
  for dark-room comfort). One accent only; the hero pill and active states own it.
- **Shape:** 20 dp radii on cards/pills, full-round on the OK disc and hero pill.
- **Motion:** 150–250 ms, standard-decelerate; nothing bounces; nothing blocks input.
  Signature moments only: hero pill morph, cast fling, volume bloom, selection-pill
  slide.
- **Iconography:** rounded, 2 dp stroke, filled when active. No emoji anywhere in
  the UI.
- **Type:** system font (Roboto/One UI Sans), tabular numerals for all timestamps.

---

## 9. What makes it premium vs. a checkbox remote (prioritized)

Build order for *feel*, highest leverage first:

1. **Latency + haptics on the core loop** (trackpad/D-pad → TV focus ring, < 100 ms
   glass-to-glass; haptic map §7.1). If this is right, everything else is decoration;
   if it's wrong, nothing else matters. Includes hardware-volume-key capture.
2. **The state-morphing hero pill** with the full wake→launch→connected macro
   narration. This is the app's reason to exist, made visible.
3. **The volume edge rail** (persistent, glowing, relative-drag, detent haptics).
   The single most distinctive daily-use element vs. SmartThings.
4. **A truthful live mirror**: interpolated scrubber, drift-snap reconciliation,
   optimistic-with-revert stateful controls (§7.2). "The phone always shows the
   truth" is the trust foundation.
5. **Auto-appearing Now Playing + mini-bar** (§1.2). Awareness without navigation.
6. **First-class audio preset + subtitle cards** — one-tap fixes for the two
   mid-movie annoyances (loud SFX, small subs), zero menu-diving.
7. **Dim mode + dark-first discipline** (§7.6). Respecting the dark room is a
   feature.
8. **Honest degraded states** (§7.3 ladder, route display, wake paths). Premium is
   mostly *how it fails*.
9. **The cast fling** (§4.2) — one signature animation, not a hundred.
10. **First-run gesture rehearsal** (§6) — 10 seconds that make trackpad-primary
    stick.

A checkbox remote has all the same buttons. It loses on 1, 3, 4, and 8 — latency,
reach, truth, and failure. Those four are the design.

---

## 10. Open questions for engineering (flagged, not blocking)

- Does the TV app expose a `remote-key` / control channel on the room WS today, or
  does app-level control need a new message family? (Design assumes a new
  `control-*` family: `control-key`, `control-seek`, `control-preset`,
  `control-subtitle`, plus a `player-state` push at state-change + 1 Hz-throttled
  position — the perf audit's §2.2 lesson: push over WS, don't poll.)
- Audio preset command surface: the four presets are specced UI-side; confirm the
  TV-side IDs and whether tunables (boost amount) will exist (§3.3 long-press sheet
  is designed for them).
- Continue-watching data over WS for the Now Playing empty state (§7.3) — worth a
  small `resume-inventory` message.
- Wake path over Tailscale (§5.2): confirm whether the desktop server can proxy WoL
  on the LAN; the UI copy branches on it.
- Whether Samsung remote API tokens survive TV factory events — drives whether
  re-pair needs a prominent recovery path or stays buried in Settings.
