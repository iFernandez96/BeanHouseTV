# TV-first control panel — full-feature design revision (2026-07-16, pass 2)

**Status:** amends the 2026-07-16 design set. This doc is the delta + the new whole;
the six deep-dives still hold except where a **[Rev]** marker in them points here.

**The reframe this pass locks in (owner direction):**

1. **TV-first, app-second.** This product is a control system for the *television*
   first and for the BeanHouse app second. The front door is a TV remote — power,
   volume, mute, input, launch, universal navigation. Controlling BeanHouse's own
   UI/playback is a secondary surface you reach into (and that auto-surfaces when
   something is playing). The app's default identity is "the TV remote," not "the
   BeanHouse companion."
2. **Intuitive, not explanatory.** User-friendly means the layout and feel are
   self-evident — recognition over instruction, direct manipulation, immediate
   feedback, standard iconography, restraint. No guided tours, no tutorial copy,
   no narrated flows. The first-run gesture rehearsal is cut; the pairing flow is
   redesigned from a worded wizard into a wordless, state-shown card (§4).
3. **Grounded in best-in-class remote UX** — researched this pass (§1), with
   explicit borrow/reject calls per source.

**Carried forward unchanged from pass 1's findings:**
- Volume + mute ride the **app plane** via Tizen `tizen.tvaudiocontrol`
  (privilege `http://tizen.org/privilege/tv.audio`): no pairing, absolute 0–100,
  real read-back (§3).
- The Samsung token is needed ONLY for power-**off**, input/source, and generic
  keys on non-BeanHouse screens. Everything else is zero-setup. The Allow prompt
  genuinely requires the physical remote once (sdb locked); it cannot be automated.

---

## 1. Research: what the best remotes teach (and what we take)

### 1.1 Apple TV Remote (iOS Control Center) — the restraint benchmark

The gold standard for zero-instruction TV control: one full-height touch area, a
single thin tier of buttons, and *nothing else*. Power is a small button in the top
corner — present, never prominent. Volume isn't even on the glass by default: the
phone's physical rocker drives it. Roughly eight visible controls total, no labels
on most of them, no tutorial anywhere — the surface is understood on sight because
every element is either a universal glyph or the one big obvious touch region.
([Apple Support](https://support.apple.com/en-us/108778),
[MacRumors guide](https://www.macrumors.com/how-to/apple-tv-remote-ios-11-control-center/))

**Borrow:**
- **A control-count budget: ≤ 10 interactive elements on the landing surface.**
  This is the discipline that makes "no instructions" possible.
- **Power demoted to a small top-corner button** — reachable intent, impossible to
  fat-finger, never competing with daily controls.
- **Trackpad as the identity of the surface.** The big region *is* the remote.
- **Hardware volume rocker as a first-class volume path** (we already had this;
  Apple validates making it primary, with on-glass volume as the visual/precise
  complement).
- **Zero labels on universal glyphs** (back, home, play/pause, mute). Text labels
  only where a glyph would be ambiguous (input names).

**Reject:** Apple can omit input switching and TV power semantics because HDMI-CEC
does the work. We don't get CEC from a phone; input and power must exist on our
glass — just at Apple's prominence level, not SmartThings'.

### 1.2 Google TV / Android TV remote — the mode-toggle and contextual-keyboard precedent

Google's remote offers "swipe control" (touchpad) vs "D-pad control" behind a
single unlabeled toggle — the exact pattern our trackpad⇄D-pad flip uses, shipped
at OS scale, understood without documentation. Its killer contextual move: when a
text field focuses on the TV, the phone offers its keyboard — the remote *reacts
to TV state* instead of making the user hunt for a keyboard button.
([mobilesyrup](https://mobilesyrup.com/2022/01/23/how-to-use-androids-built-in-google-tv-android-tv-remote/),
[XDA](https://www.xda-developers.com/google-tv-app-adds-remote-control-android-tv/))

**Borrow:**
- The **unlabeled region-mode toggle** (already designed; keep) — extended to a
  third mode for the long-tail key grid (§5.3), so "more buttons" is a mode of the
  one region, not a new place.
- **Context-reactive input**: when BeanHouse telemetry reports a focused text
  field (future `screen` channel field), surface the phone keyboard inline. Design
  now, capability-gate until the TV reports it.

**Reject:** Google's remote lives two taps deep (app → remote overlay). Ours *is*
the app; the remote is tab zero.

### 1.3 Roku mobile app — the "do what the plastic remote can't" lesson

Roku's app wins users not by replicating the remote but by adding phone-only
superpowers: full keyboard search and private listening through the phone's
headphones. The remote screen itself, however, is a button grid that inherits
plastic-remote clutter — the app's value is in the additions, not the layout.
([MakeUseOf](https://www.makeuseof.com/roku-app-tips-and-tricks/),
[Roku redesign case study](http://www.nicholascanilang.com/roku-remote-use-your-phone-as-a-remote-control))

**Borrow:** every surface must include something the physical Samsung remote
cannot do — our live absolute volume level, the seek scrubber, casting, launch
macros. That's the reason this app exists; keep those phone-only powers visible.

**Reject:** the grid-of-plastic-buttons layout. A phone remote that mimics a
physical remote's button sheet is a missed medium.

### 1.4 Samsung SmartThings remote — the anti-pattern (unchanged from pass 1)

Cold-start lag, everything centered instead of thumb-anchored, volume buried,
mushy feedback, no app awareness. It remains the bar to beat and the cautionary
tale: a first-party remote with every feature and no feel.

### 1.5 Logitech Harmony / Sofabaton — activities beat devices; setup ceremony kills

Harmony's enduring insight: users think in **activities** ("watch a movie"), not
devices — one button that runs the whole macro. Its enduring failure: a heavy
setup ceremony (account, hub, device database wizardry) that made the first hour
miserable; Sofabaton's X1S survives as the simpler successor largely because its
setup is lighter, and reviewers still knock complexity wherever it leaks through.
([HomeTechHacker](https://hometechhacker.com/sofabaton-x1s-replace-your-harmony-remote/),
[AVS Forum review](https://www.avsforum.com/threads/sofabaton-x1s-universal-remote-review-simplifying-complexity.3299977/))

**Borrow:**
- The **BeanHouse chip is an activity button**, not an app launcher: one tap =
  wake TV → launch app → connected, self-narrating through its own state morphs
  (pass-1 hero pill, kept, resized to chip prominence under TV-first).
- **Zero setup ceremony.** No first-run wizard at all now; pairing is just-in-time
  and only for the three token-gated extras.

**Reject:** Harmony's per-activity custom screens of macro buttons — user-built
button walls are clutter with extra steps (Sofabaton's app shows the same trap).

### 1.6 Plex / Jellyfin phone remotes — the inverse of our problem

App-plane-only remotes: gorgeous now-playing mirrors (scrubber, metadata, seek —
validated second-screen value) that go inert the moment you need the *television*
(volume, power, input). They prove both halves of our thesis: the app-plane
second screen is worth building, and it cannot be the front door of a thing that
calls itself a remote. Our two-plane merge — with volume now on the app plane —
is precisely the repair of this gap.

### 1.7 Distilled principles applied throughout

1. **One obvious surface, ≤ 10 controls, trackpad identity** (Apple).
2. **Modes of one region, not more regions** (Google's toggle).
3. **Phone-only superpowers earn the app its place** (Roku).
4. **Activities, not devices; zero ceremony** (Harmony's win and its grave).
5. **Thumb-anchored, instant, felt** (SmartThings inverted; pass-1 haptics/latency
   contracts unchanged).
6. **State is shown, never narrated** (Apple/AirPods pattern language; drives the
   wordless pairing card, §4).

---

## 2. The revised architecture

### 2.1 The two planes (feature assignment after both revisions)

| Plane | Transport | Features | Setup |
|---|---|---|---|
| **App plane** | existing sender WS :8787 (`app-*`) | D-pad/OK/back inside BeanHouse, transport, seek, open media, screen nav, audio presets, subtitles, **volume (absolute 0–100)**, **mute (absolute)** | none |
| **TV plane, unpaired half** | Samsung REST :8001 + WoL | **launch BeanHouseTV**, app status, **power-ON** | none |
| **TV plane, paired half** | Samsung `wss:8002` token keys | **power-OFF**, **input/source**, generic keys for non-BeanHouse contexts (Smart Hub D-pad, Home, media, numbers, colors) | one-time Allow, just-in-time (§4) |

**The consequence:** the entire daily product — wake, launch, navigate, play,
seek, open, volume, mute, subtitles, presets, cast — works with **zero setup**.
Pairing is purely the "my phone may also impersonate a Samsung remote" upgrade,
and it asks for itself only when touched.

### 2.2 Surface hierarchy (TV-first)

```
bottom nav:   [ REMOTE ]   [ BEANHOUSE ]   [ CAST ]        gear = Settings push
                 ▲               ▲              ▲
        the TV remote.    the app's second   phone library
        Default tab,      screen: now-       → send to TV.
        default identity, playing mirror,    (unchanged)
        works on ANY      scrubber, presets,
        TV context.       subtitles, app nav.
```

- **Remote** is the landing tab, always, on every cold launch. It is a *TV*
  remote: it drives whatever the TV is showing. When BeanHouse happens to be
  foreground, the same gestures ride the app plane (lower latency, app-aware);
  when it isn't, they ride Samsung keys. The user never chooses a pipe; the
  surface never changes shape.
- **BeanHouse** (renamed from "Now Playing") is the reach-into surface for the
  app: the live now-playing mirror when something plays; app navigation shortcuts
  + continue-watching when idle. Auto-surface behavior is kept exactly as pass 1
  (§1.2 of ux-interaction.md): it *offers* itself when playback starts, it never
  yanks.
- **Cast** unchanged.
- The status strip, mini now-playing bar, degraded-state ladder, haptics map,
  dim mode: all unchanged from pass 1.

What moved under TV-first: power, input, and the generic key set are promoted
from "long-tail sheet behind an overflow" (pass-2 draft) into the Remote surface
itself — at Apple-prominence, not SmartThings-prominence (§5). Presets/subtitles
stay on the BeanHouse tab (they are app features; they never belonged on the TV
remote face).

---

## 3. Volume: a true live level, zero pairing

Unchanged in substance from this pass's first draft; restated here as the
canonical spec. The edge rail (`ux-interaction.md` §2.4) is kept — it is the
signature — upgraded from "relative nudger with a guessed dot" to a live
instrument. **Rail v2:**

### 3.1 At rest, the level is the glow

28 dp touch strip, full content height, holding-side edge, on **every tab**:

```
          │            unfilled: hairline cream 14%, 2dp
          ┿            level head: 6dp gold dot + soft glow at the
          ┃            confirmed level (62/100 → 62% up the rail)
          ┃            filled: gold 2.5dp + faint bloom
          │            (gold = "an amount" — the visual system's rule)
```

- Fill height = **confirmed TV state from telemetry**. When volume changes from
  anywhere — physical remote, TV buttons, another phone — the change-listener
  pushes and the rail glides to the new level (200 ms). The remote in your hand
  visibly *knows*. This is the single clearest "shown, not narrated" state in the
  app, and the moment that sells the app-plane move.
- Muted: fill desaturates to 30%, hairline goes dashed, head hollows to a ring.
  Level preserved — mute is a veil, not zero.

### 3.2 Touch: absolute display, relative gesture

Touching blooms the rail to a full slider with a live `numeral.xl` level chip
(`62`) tracking the thumb.

- **Drag mapping stays relative** (~1 level per 8 dp). A thumb landing at 80% of
  the rail must never slam volume to 80. Display absolute, gesture relative.
- The wire is **absolute `set-volume {level}`** (confirmed + accumulated delta),
  throttled 1 frame/75 ms, last-writer-wins by `cid` supersede (same coalescing
  class as `seek-to`). Absolute ⇒ **idempotent** — pass 1's "volume is not
  idempotent, never double-fire" caution is obsolete; a lost or duplicate frame
  cannot overshoot.
- Release → final `set-volume`, subtle pending ring until ack, settle on
  telemetry truth. Drift > 2 levels → visible snap + soft failure haptic
  (honesty contract unchanged).
- Taps top/bottom = ±1; long-press = accelerating ramp; double-tap = mute —
  now **absolute** `set-mute {muted: !confirmed}`, un-double-fireable.
- Hardware rocker while foreground = same absolute steps + the compact overlay
  (Apple's primary volume path, our precise on-glass complement).
- The transient overlay also appears (1 s, subdued, no haptic) on *external*
  changes — capped at once per 3 s, never in dim mode.

### 3.3 Routing ladder (honest degradation)

| TV context | Route | Rail costume |
|---|---|---|
| BeanHouse live (green) | app plane `set-volume`/`set-mute` | full: level fill + head + numbers |
| Other context, **paired** (amber) | `KEY_VOLUP/DOWN/MUTE` (relative, no read-back) | no fill/head; faint `∧ ∨` chevrons at thirds; overlay shows `+ / −` ticks, mute shows toggle glyph |
| Other context, **unpaired** (amber) | none | rail dormant at 45%; tap raises the BeanHouse activity chip's glow (launch restores volume in ~2 s) or, held, the pairing card |
| TV asleep/unreachable | none | hidden with the rest |

The costume change is the tell: *numbers mean we know; chevrons mean we're
nudging.* No copy explains this; the two costumes are visually incommensurable.

### 3.4 Protocol delta (fold into `app-control-protocol.md` at implementation)

```jsonc
// app-command additions (coalescable, last-writer-wins like seek-to)
{ "name": "set-volume", "args": { "level": 62 } }     // int 0..100, TV clamps
{ "name": "set-mute",   "args": { "muted": true } }   // absolute, not toggle

// app-telemetry addition
{ "channel": "volume", "seq": 88, "data": { "level": 62, "muted": false } }
// cadence: on connect + event-driven from tvaudiocontrol.setVolumeChangeListener
// (fires for ALL volume changes, any source)

// app-hello capability additions
"capabilities": { "volume": true, "mute": true, ... }
```

TV side: `tizen.tvaudiocontrol.setVolume/setMute/getVolume/isMute/
setVolumeChangeListener`, behind the `tv.audio` privilege in `config.xml`.
Privilege missing / not-a-TV → capability `false` → panel falls back down the
ladder. Ack codes: `failed/audio-api-error`; out-of-range levels are clamped and
applied, not rejected.

---

## 4. Pairing: a wordless, just-in-time moment

### 4.1 Principles (revised for intuitive-not-explanatory)

1. **The core product never mentions pairing.** No setup step, no banner, no
   badge nagging. A user who never touches power-off, input, or Smart Hub never
   learns it exists.
2. **Dormancy is the affordance.** Token-gated controls sit visibly **dormant** —
   45% opacity, hairline intact, layout position permanent (muscle-memory rule).
   Dormant ≠ disabled-flat: they respond to touch. This is the standard
   "grayed = available but needs something" pattern every phone user already
   reads; it needs no words.
3. **Touching a dormant control *is* the pairing gesture.** No prompt sheet with
   a Start button; the tap itself opens the Samsung socket and raises the card —
   the TV's own Allow dialog appears in the same beat. Direct manipulation: the
   user's action causes the visible effect on both screens simultaneously.
4. **State is shown, not narrated.** The card is an image of the situation, not
   a paragraph about it (§4.2).
5. **The triggering action completes itself** after a successful pair. Tap
   input → pair → the input selector opens. Intent is never dropped as a reward
   for pairing.
6. **Once, forever, recoverable.** Token in Keystore-backed encrypted prefs keyed
   by TV `duid`; revocation detected silently; re-pair reuses the same card.

### 4.2 The pairing card — all states, minimum words

One compact bottom card (`surface.3`, 24 dp radius, light scrim — the remote
stays visible and *live* behind it; volume still works, it's app-plane). The
card's content is a **live diorama**: a drawn TV frame showing a faithful mock of
Samsung's actual Allow dialog, with the phone's state expressed by what the
diorama does. Copy budget: **one short line per state, zero body text.**

**State A — dormant (resting).** No card. Gated controls at 45%. That's the
entire "never-paired" UX. Settings carries one quiet row: `Full TV remote  ·  ○`
(hollow dot = not paired; filled sage dot once paired — same dot grammar as the
status strip).

**State B — waiting (tap on any dormant control).** The card rises; the phone
has *already* sent the token-less `wss:8002` connect; the real dialog is already
on the TV.

```
┌──────────────────────────────────────┐
│                 ──                   │
│      ┌────────────────────────┐      │
│      │  ┌──────────────────┐  │      │   diorama: TV frame with the
│      │  │ Allow BeanHouse  │  │      │   Allow dialog mock; its
│      │  │ to connect?      │  │      │   [Allow] button pulses softly
│      │  │  [Deny] [ALLOW]◄─┼──┼──╮   │   ← a drawn OK-button glyph
│      │  └──────────────────┘  │  🕹   │   with a thumb-press animation
│      └────────────────────────┘      │   loops beside it (the physical
│                                      │   remote, pressing OK)
│         Allow on the TV              │   ← the one line (label, 17sp)
│                 ◌                    │   breathing ember ring, 30s
│                                      │   sweep = the honest budget
└──────────────────────────────────────┘
```

The diorama shows *what to do* the way a diagram on an AirPods pairing card does:
the on-TV dialog, the remote, the pressed button. Nobody reads instructions;
everybody reads the picture. Swipe-down dismisses (memoryless — next dormant tap
shows it again identically; there is no "don't ask again" because there is no
other path to these features).

**State C — paired.** The diorama's dialog flips to a sage ✓; success haptic
(double-tick rising); card auto-dismisses in ~1 s; **all dormant controls fade to
full opacity together** (400 ms, simultaneous — a quiet app-wide "unlock" moment,
shown not told); the triggering action executes.

**State D — denied / timed out.** The ring completes empty and becomes a single
`↻` icon-button; the diorama's dialog greys. One line swaps in: `The TV didn't
allow it`. Tap `↻` → back to B. (The Device Connection Manager recovery path —
removing a stale "BeanHouse" entry in TV settings — lives in Settings ›
Full TV remote as a collapsed row, not on this card. Rare failure detail does not
belong in the moment.)

**State E — TV asleep/unreachable.** Instead of the card, the tap routes to what
the user actually needs first: the BeanHouse activity chip enters its existing
"wake" morph (`⏻` face, glowing) and the tapped control pulses once toward it.
No card, no copy — the surface points at the prerequisite. After wake, the next
tap on the control pairs normally. (One chained affordance instead of a modal
explaining power states.)

**State F — re-pair (token revoked).** Detected on a token'd connect yielding no
token / `ms.channel.unauthorized`: token cleared silently, gated controls return
to dormant. Nothing interrupts the user at detection time. The next gated tap =
State B again, verbatim — the pattern already learned. Settings row's dot goes
hollow with a faint amber ring (state shown; the row expands to `Re-pair` /
`Forget`).

### 4.3 First-run: deleted

The pass-1 first-run flow (§6 of ux-interaction.md) is cut entirely — no TV
picker ceremony (pre-filled from the sender config that already exists), no
Allow step (JIT now), **no gesture tutorial** (the trackpad's dot-grid texture,
the status strip, and instant TV feedback are the teaching; Apple ships this
model with zero instruction to a billion users). Cold install lands directly on
the Remote tab. If the TV is off, the BeanHouse chip already wears its `⏻ ` face
— the first screen *is* the first action.

---

## 5. The Remote tab — the TV remote, redesigned TV-first

### 5.1 Layout (S24 Ultra portrait, right-hand default, mirrorable)

Control-count check: 9 interactive elements at rest (chip, source, trackpad,
mode strip, back, home, play/pause, mute, power) + rail + tab bar. Inside the
Apple budget.

```
┌──────────────────────────────────────┐
│ ● Living Room TV              ⏻   ⚙ │  status strip · POWER (small,
│                                      │  top-right corner — Apple CC
│  ┌─────────────────────┐ ┌────────┐  │  position) · gear
│  │ ᓚᘏᗢ  BeanHouse      │ │ HDMI 1 │  │  ACTIVITY CHIP (state-morphing
│  └─────────────────────┘ └────────┘  │  hero, §5.2) · SOURCE chip
│                                      │
│  ┌─────────────────────────────┐ ┃   │
│  │                    ⊡ ⊞ ⑫   │ ┃   │  TRACKPAD region (~48% height)
│  │                             │ ┃   │  mode strip top-right (§5.3)
│  │                             │ ┃◄──┼─ VOLUME RAIL (live level, §3)
│  │                             │ ┃   │
│  │                             │ ┃   │
│  └─────────────────────────────┘ ┃   │
│                                  ┃   │
│    ‹          ⌂          ⏯   🔇 ┃   │  one button tier: back · home ·
│                                      │  play/pause · mute  (56dp)
│ ┌──────────────────────────────────┐ │
│ │ ▓ The Iron Giant ── ── ──   ⏸   │ │  mini now-playing bar (when
│ └──────────────────────────────────┘ │  media loaded; taps → BeanHouse)
│   REMOTE      beanhouse      cast    │
└──────────────────────────────────────┘
```

Changes from pass 1, and why:

- **Power moves to the top corner** (was far-left of a utility row). Apple's
  placement: findable in one glance, out of the thumb's hot path, needs a
  deliberate reach — which *is* the friction power deserves, achieved by position
  instead of by rules. Behavior: TV off → wake (WoL, unpaired); TV on → power-off
  (paired; dormant until then). The playing-media 2 s inline undo chip survives.
- **The hero pill becomes the activity chip**, sharing a row with Source. Still
  state-morphing (off → `⏻` face · other-input → filled ember `▶` · foreground →
  quiet ✓ chip · failed → `↻`), still the once-a-night macro — but under TV-first
  it no longer owns a full-width row; the TV surface identity does.
- **Source is a first-class chip**, labeled with the current input name when
  known, `Source` when not (never fake certainty — Samsung keys give no input
  read-back; we show last-set + REST-detected app context, or the neutral label).
  Tap → compact chip-row selector (named inputs, current checked when known).
  Dormant until paired. Input switching is near-daily in a PC-connected living
  room; burying it behind an overflow (pass-2 draft) was wrong under TV-first.
- **One button tier, four buttons**: back, home, play/pause, mute. The pass-1
  ⏪10/10⏩ skip pair leaves the Remote face — skips are media controls and live
  one tab away plus on the mini bar and as trackpad double-tap zones on the
  BeanHouse tab; Apple's remote face carries transport as a single ⏯ and so do
  we. (Fewer buttons on the face than SmartThings by an order of magnitude; every
  one of these four is a universal glyph needing no label.)
- **Transport/back/home routing unchanged**: app plane in green, Samsung keys in
  amber (dormant-when-unpaired in amber; full-opacity in green — opacity tracks
  routing context, which quietly *shows* the two-plane reality without one word).

### 5.2 The trackpad (unchanged mechanics, wider jurisdiction)

All pass-1 trackpad mechanics stand (swipe/fling/hold-at-edge/two-finger-back,
< 30 ms dispatch, direction-lock, haptic map). Under TV-first its jurisdiction is
explicit: it drives *whatever the TV shows* — BeanHouse focus (green, app plane)
or Smart Hub / any app (amber, Samsung keys, dormant until paired). Same
gestures, both worlds, zero relearning. This *is* the universal remote; it is not
a separate feature.

### 5.3 The mode strip: `⊡ ⊞ ⑫` — three faces of one region

Google's swipe⇄D-pad toggle, extended by one: a 3-glyph segmented strip at the
trackpad's top-right corner morphs the region between:

1. **`⊡` Trackpad** (default) — as above.
2. **`⊞` D-pad** — the pass-1 ring cluster (hold-to-repeat, same chrome).
3. **`⑫` Keys** — the long-tail grid, *in the same region* (not a sheet, not a
   tab — more buttons is a mode of the surface, never a new place):

```
   ┌─────────────────────────────┐
   │  1    2    3        ⊡ ⊞ ⑫  │   number pad (64dp keys)
   │  4    5    6                │
   │  7    8    9                │
   │  −    0    ⏎   PRE-CH       │
   │  ── ── ── ── ── ── ── ──    │
   │  CH∧  CH∨   ⏪  ⏩  ■        │   channel rocker · raw media keys
   │  🅰   🅱   🅲   🅳           │   colored keys (24% fills + dot)
   │  TOOLS  INFO  GUIDE  EXIT   │
   └─────────────────────────────┘
```

   Everything outside the region (chips, buttons, rail) stays put, so a TV
   dialog spawned by INFO/GUIDE is navigated by flipping back to `⊡` — one thumb
   motion on the strip, no surface juggling. The whole Keys face is
   Samsung-plane: dormant until paired; the first key tap raises the pairing
   card. Mode choice persists per session; cold launch always restores `⊡`.

- Selected mode = ember treatment on its glyph (standard active grammar). No
  labels; `⑫`'s meaning is obvious the moment it's tapped once, and it's a
  ≤ once-a-month face.

### 5.4 The BeanHouse tab (the secondary surface, formerly "Now Playing")

Content is pass-1's Now Playing screen intact (scrubber with precision gears,
transport with skips, preset picker, subtitle card, next-up, dim mode) plus the
app-navigation affordances promoted from the pass-1 remote:

- **Idle state** (nothing playing): continue-watching resume card (when telemetry
  provides it) + a quiet route chip row — `Home · Library · Sources · Queue` —
  riding `navigate-to-screen`. The second-best screen in the app, as pass 1
  intended, now clearly the *app's* home rather than a hollow "nothing playing."
- Auto-surface on playback start: unchanged pass-1 behavior (offer, never yank).
- Tab icon: the cat-glyph "beanhouse" mark with the live equalizer overlay when
  playing (recognition: this tab is the *house*, the Remote tab is the *TV*).

### 5.5 Reachability + everything-reachable audit

| Action | Taps from cold | Pairing? |
|---|---|---|
| Volume / mute / trackpad / play-pause / back / home | 0 | no |
| Wake TV / launch BeanHouse (activity chip) | 1 | no |
| Power off | 1 (corner) | JIT |
| Switch input | 2 (Source → chip) | JIT |
| Drive Smart Hub / other apps | 0 (trackpad, amber) | JIT |
| D-pad mode / long-tail keys | 1 (mode strip) | keys: JIT |
| Seek / presets / subtitles / app routes | 1 tab | no |
| Cast a video | 2 | no |
| Re-pair / forget | 2 (gear → row) | — |

Thumb arc: chip row sits at the arc's top edge (once-a-night actions), trackpad
center at natural rest, button tier + rail fully in-arc, power deliberately
out-of-arc. Nothing frequent above the 55% line.

---

## 6. Visual-system additions (delta to `visual-design.md`)

- **`bh.rail.live`** — Rail v2 (§3): gold fill-to-level + head dot at rest;
  dashed/hollow mute costume; chevron relative costume; bloom slider +
  `numeral.xl` chip on touch (40 ms soft-joint lag). Gold stays exclusive to
  amounts; the rail is the rule's showcase.
- **`bh.state.dormant`** — the token-gate treatment: content at 45% opacity,
  hairline intact, no fill change, position permanent. Distinct from `disabled`
  (35%, faint text): dormant elements are *touchable* and slightly warmer.
  Opacity animates 200 ms with routing-context changes; on pair success all
  dormant elements restore simultaneously (400 ms, no stagger).
- **`bh.card.pairing`** — the diorama card (§4.2): `surface.3`, 24 dp radius,
  light scrim (40%, remote stays live behind it); TV-frame illustration 96 dp
  with the Allow-dialog mock; the pulsing OK-press loop (2 s cycle, drawn remote,
  ≤ 3° motion); breathing ember ring with a 30 s sweep; sage ✓ flip on success;
  `↻` icon-button on failure. One `label.lg` line max.
- **`bh.strip.mode`** — the `⊡ ⊞ ⑫` segmented strip: 3 × 32 dp glyph targets,
  `surface.2` pill, active glyph ember, 150 ms selection-pill slide (same motion
  as the preset picker). Region content cross-fades 180 ms on mode change.
- **`bh.pad.keys`** — the Keys face grammar: 64 dp number keys
  (`numeral`-weight), 56 dp word keys (`label`), colored keys as 24% fills with a
  solid 8 dp dot (never full-saturation fills in the dark room). Same pressed
  grammar and haptics as everything else.
- **Source chip** — reuses the standard chip grammar; label swaps between an
  input name (known) and `Source` (unknown). Never a checkmark without knowledge.

---

## 7. Phase-plan impact (deltas to SYNTHESIS)

- **Phase 1 grows volume/mute** (app plane): `set-volume`/`set-mute`, `volume`
  telemetry, `tv.audio` privilege, Rail v2. The #1 daily control ships in the
  low-risk phase, before any Samsung-plane code exists — the biggest schedule win
  of the revision.
- **Phase 1/2 layout lands TV-first**: Remote tab in its §5 form (Samsung-plane
  elements present but dormant), BeanHouse tab replaces Now Playing naming.
- **Phase 3 shrinks and de-risks**: `TvRemoteClient` carries only power-off,
  input, generic keys + the pairing card; launch/WoL (unpaired REST + UDP) can
  land earlier with the activity chip. The on-device Allow stops gating anything
  daily — it fires JIT in the user's hands, not in a setup ceremony.
- **Phase 4**: Keys face polish (colored keys, input names editor), contextual
  keyboard (when the TV reports text-field focus).
- **Cut from all phases:** the first-run wizard and gesture tutorial.

---

## 8. Top design decisions for "TV-first + intuitive" (ranked)

1. **The landing surface is a television remote, and the app plane hides inside
   it.** One trackpad, one button tier, power in the corner, source as a chip —
   Apple-TV-Remote restraint (≤ 10 controls, no labels on universal glyphs) —
   while the routing (app WS vs Samsung keys) tracks TV context invisibly.
   BeanHouse-specific control is a named secondary tab you reach into; the
   product's identity is "the TV remote that happens to be supernatural inside
   BeanHouse," not the reverse.
2. **Dormancy replaces explanation as the entire pairing UX.** Token-gated
   controls sit at 45% opacity — the universally pre-learned "needs something"
   pattern — and touching one *is* the pairing action: the TV's Allow dialog and
   a wordless diorama card (picture of the dialog + a pulsing OK press + one
   line + an honest 30 s ring) appear in the same beat. Success is shown by the
   app-wide simultaneous un-dimming; the triggering tap then completes itself.
   Zero tutorial, zero wizard, one sentence on screen at any time.
3. **Volume is a live absolute instrument on the app plane.** tvaudiocontrol
   gives 0–100 with read-back and no pairing; the edge rail's resting glow *is*
   the TV's true level, it moves when anyone changes volume anywhere, the wire is
   idempotent absolute-set, and the gesture stays relative so a landing thumb
   can't slam the level. When the route degrades to Samsung keys the rail changes
   costume (numbers → chevrons) instead of pretending — state shown, never
   narrated.
4. **"More buttons" is a mode, never a place.** The one region morphs
   `⊡ trackpad / ⊞ D-pad / ⑫ keys` via an unlabeled segmented strip (Google TV's
   shipped toggle pattern, extended once). The full universal remote — numbers,
   channel, colors, Tools/Info/Guide/Exit — costs zero permanent chrome and zero
   new navigation; the daily face never gains a single button (rejecting Roku's
   plastic-grid layout while keeping its lesson that the phone must do what
   plastic can't).
5. **Activities, not devices; zero ceremony anywhere.** The BeanHouse chip is a
   Harmony-style one-tap activity (wake → launch → connected, self-narrating
   through state morphs), first-run is deleted outright, and pairing exists only
   as a just-in-time moment for the three Samsung extras — the setup-ceremony
   failure that killed Harmony is structurally impossible here because there is
   no setup surface to get lost in.

**Research sources:**
[Apple Support — Apple TV Remote on iPhone](https://support.apple.com/en-us/108778) ·
[MacRumors — Control Center Apple TV Remote](https://www.macrumors.com/how-to/apple-tv-remote-ios-11-control-center/) ·
[mobilesyrup — Android's built-in Google TV remote](https://mobilesyrup.com/2022/01/23/how-to-use-androids-built-in-google-tv-android-tv-remote/) ·
[XDA — Google TV app remote](https://www.xda-developers.com/google-tv-app-adds-remote-control-android-tv/) ·
[MakeUseOf — Roku app tips](https://www.makeuseof.com/roku-app-tips-and-tricks/) ·
[Nicholas Canilang — Roku mobile redesign case study](http://www.nicholascanilang.com/roku-mobile-app-redesign) ·
[HomeTechHacker — Sofabaton X1S vs Harmony](https://hometechhacker.com/sofabaton-x1s-replace-your-harmony-remote/) ·
[AVS Forum — Sofabaton X1S review](https://www.avsforum.com/threads/sofabaton-x1s-universal-remote-review-simplifying-complexity.3299977/)
