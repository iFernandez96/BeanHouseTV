# BeanHouse Control Panel — Visual Design System

Phone remote + second screen for the BeanHouse home cinema. Target device: Samsung S24 Ultra
(6.8" LTPO AMOLED, 1440x3120, ~505 ppi, 120 Hz). Primary context: couch, room lights off or
very low, one-handed, glanced at rather than stared at.

Grounding source of truth: the TV app at `beanhouse-tv/css/app.css` (the "BeanHouseTV 0.5 —
cozy home-cinema system" theme block, line 145+). Everything below derives from that theme,
re-tuned for a handheld OLED at 30 cm instead of a QLED at 3 m.

---

## 1. Brand carry-over: same house, different room

The TV app's identity, distilled:

- **Warm espresso darkness.** Not neutral gray-black; every dark on the TV is brown-shifted
  (`#120d0b` bg, `#241812` panels, `#2b1e19` tiles). It reads like lamplight on dark wood.
- **Ember + gold + sage.** Primary accent is a burnt-ember orange (`#e67b47`), secondary is
  candle-gold (`#efc36d`), status-good is a muted sage (`#a8bd8c`). No pure saturated hues.
- **Cream, never white.** Text is `#fff8e9` / muted `#bda995`. Nothing is `#ffffff` except
  tiny focus details.
- **Serif headlines, humanist body.** Georgia for h1/h2/panel titles, Avenir Next/Trebuchet
  for everything else. The serif is what makes it feel like a living room, not a dashboard.
- **The cats.** Coco (calico), Panther (black), Mushu (tuxedo). On the TV they are ambient
  scene actors (sleeping in the hero, patrolling the library). The house-shaped logo mark
  with the three cats and the little steak inlay is the brand mark.
- **Baked backdrop + flattened surfaces.** One rich backdrop image, surfaces are flat fills
  with hairline warm borders (`rgba(251,226,184,.16)`), soft large shadows, generous radii.

How that translates to a phone remote — **family, not clone**:

| TV | Phone |
|---|---|
| Espresso `#120d0b` background over a baked backdrop image | **True black `#000000` base** (OLED off-pixels) with an espresso *glow* layer; the backdrop image does NOT carry over — a photo backdrop at arm's length is noise, and lit pixels cost battery and night-vision |
| Big serif headlines everywhere | Serif reserved for **two places only**: the wordmark and the now-playing title. Everything else is the system sans. A remote is a tool first |
| Ambient cat GIF scenes | Cats become **small, quiet, stateful**: a single mascot slot tied to connection/playback state (see §9). No autonomous animation loops on the phone |
| Focus rings (D-pad navigation) | **Pressed states** (touch). The cream outline focus language maps to a cream ripple + scale-press language |
| Gold used decoratively (eyebrows, meters) | Gold reserved for **volume and progress** — the two "amount" surfaces — so it earns a meaning |

One sentence to test every screen against: *"a warm ember glowing in a dark room."* If a
screen looks like a generic black Material remote with orange sprinkled on it, it fails.

---

## 2. Color

### 2.1 Dark palette (the palette)

Tuned for AMOLED in a dark room: base is true black, everything luminous is warm-shifted,
peak text luminance is capped well below white, and large fills stay under ~12% luminance
so the phone never becomes a flashlight next to the TV.

**Base + surfaces**

| Token | Hex | Use |
|---|---|---|
| `bh.black` | `#000000` | App background. True black, pixels off. Non-negotiable on OLED |
| `bh.surface.1` | `#17100C` | Cards, tab bar, sheet backgrounds — the first lift off black |
| `bh.surface.2` | `#221711` | Elevated: pressed wells, chips, the D-pad plate, sliders' tracks' housing |
| `bh.surface.3` | `#2E1F17` | Highest: dialogs, the volume overlay, menus (matches TV `#2b1e19` family) |
| `bh.hairline` | `#FBE2B8` @ 14% (`#FBE2B824`) | Borders on surfaces — the TV's warm hairline, slightly stronger for small-screen legibility |
| `bh.hairline.strong` | `#FBE2B8` @ 26% | Selected chip borders, dialog borders |
| `bh.scrim` | `#0D0807` @ 88% | Behind sheets/dialogs (TV modal-backdrop was `rgba(13,8,7,.93)`) |

Surfaces are *flat fills*, no gradients, hairline-bordered — same construction as the TV
panels. Elevation on this app is expressed by surface step + hairline, **not** by big drop
shadows (shadows on true black are invisible anyway). Only sheets/dialogs get a shadow
(`0 12px 40px #000000 @ 60%`) because they float over content.

**Text**

| Token | Hex | Use |
|---|---|---|
| `bh.text` | `#F4E9D4` | Primary text. Deliberately dimmer than the TV's `#fff8e9` — at 30 cm in the dark, full cream glares. ~91% of the TV cream's luminance |
| `bh.text.muted` | `#BDA995` | Secondary text, labels, timestamps (TV `--muted`, unchanged) |
| `bh.text.faint` | `#8A7867` | Disabled text, tertiary metadata |
| `bh.text.on-ember` | `#24130C` | Text on the primary/launch button (TV primary uses this) |

Contrast checks (WCAG against the surface each sits on): `bh.text` on `#000` = 16.9:1, on
`surface.3` = 12.4:1. `bh.text.muted` on `surface.1` = 7.6:1. `bh.text.faint` on
`surface.1` = 4.1:1 — used only for disabled/tertiary, never for actionable labels.

**Accents**

| Token | Hex | Use |
|---|---|---|
| `bh.ember` | `#E67B47` | THE brand accent (TV `--cyan` slot). Primary actions, active tab, play state, scrubber fill head |
| `bh.ember.deep` | `#8E432C` | Pressed/gradient-low end of ember (TV primary-player-action low stop) |
| `bh.ember.glow` | `#E67B47` @ 24% | Glows, ripples, selected-chip fills, focus halos |
| `bh.gold` | `#EFC36D` | Volume level, progress/buffer fills, "amount" surfaces only (TV `--gold`) |
| `bh.cream.hi` | `#FFF3D5` | Pressed-state flashes, the ripple color, tiny highlights (TV focus outline color) |

**Status**

| Token | Hex | Use |
|---|---|---|
| `bh.green` | `#A8BD8C` | Connected, direct-play, healthy (TV `--green` sage, unchanged) |
| `bh.green.dim` | `#49593966` | Green pill fills (TV receiver-pill bg) |
| `bh.amber` | `#EFC36D` | Connecting, transcoding, degraded — shares gold's hex deliberately; amber state + amount surfaces never co-occur in one component |
| `bh.red` | `#D66F58` | Disconnected, errors (TV offline-pill dot). NOTE: warm terracotta, not alarm red — errors in this house are "the cat knocked something over," not a fire |
| `bh.red.dim` | `#632B2247` | Red pill fills |

Status colors are *desaturated by design* — matching the TV, and because saturated red/green
dots in a dark room pull the eye away from the television. The status pill also always
carries a text label; color is never the only signal (Coco-is-colorblind rule).

### 2.2 Light mode: no.

Ship dark-only. Justification:

1. **The context is singular.** This app exists to be used while a TV plays in a dark or
   dim room. A light theme would be actively hostile to its one job (blasting 400 nits of
   cream at a dark-adapted eye).
2. Daytime use ("pause it, the pizza's here") is seconds long; the dark UI at daytime
   brightness is perfectly legible — cream-on-black has 16:1 contrast.
3. The brand is *cozy-dark*. There is no light BeanHouse identity to be consistent with;
   the TV app has no light mode either.
4. Half the QA surface, zero token forks.

Concessions instead of a light theme: respect the system font-size setting, keep contrast
ratios high enough for bright rooms (done, see above), and set
`android:windowLightStatusBar=false` permanently with a `#000000` window background so
launch and app match.

---

## 3. Typography

### 3.1 Families

- **UI face: the system sans, no bundled font.** On the S24 Ultra that's Samsung One
  (via `sans-serif` / Roboto aliasing under One UI); elsewhere Roboto/Google Sans flavor.
  Recommendation: **system font for all UI text.** A remote must feel like a native
  extension of the phone — instant, personal, respectful of the user's font-size settings.
  Bundling Avenir-alikes would cost more in "why does this feel like a web app" than it
  buys in brand.
- **Brand face: a serif, used surgically.** The TV uses Georgia; on Android the honest
  equivalent is **`serif` (Noto Serif)** — zero bytes, and Noto Serif's warmth is close
  enough. Used in exactly two places:
  1. The **wordmark** in the header: "BeanHouse" serif + "REMOTE" gold small-caps sans
     (mirrors the TV's `brand-copy` construction).
  2. The **now-playing title** on the Now Playing screen.
  Nowhere else. If it shows up on a button, it's a bug.
- **Numerals:** `font-feature-settings: tnum` (tabular) on scrubber times, volume %, and
  any counting text — the TV does this on the timeline; on a phone it stops the time
  readout from jittering during playback.

### 3.2 Scale

Base unit 4 dp. Sizes in sp (respect user scaling everywhere except `display` which may
cap at 1.3x to protect layout).

| Token | Face / weight | Size / line | Tracking | Use |
|---|---|---|---|---|
| `display` | Serif 500 | 28/34 | -0.02em | Now-playing title (2-line max, ellipsize) |
| `wordmark` | Serif 600 | 22/28 | -0.02em | "BeanHouse" in the header |
| `title` | Sans 600 | 20/26 | -0.01em | Screen titles, dialog titles |
| `section` | Sans 700 | 13/16 | +0.12em, UPPERCASE | Section eyebrows ("PRESETS", "SUBTITLES") — gold `bh.gold` at 80%, the TV's eyebrow pattern |
| `body` | Sans 400 | 16/22 | 0 | Descriptions, list rows |
| `label.lg` | Sans 600 | 17/22 | 0 | Big touch labels: preset chips, launch button, dialog buttons |
| `label` | Sans 600 | 14/18 | +0.01em | Tab bar labels, secondary buttons, status pill |
| `caption` | Sans 500 | 12/16 | +0.02em | Timestamps, device sublines, toast secondary line |
| `mono.time` | Sans 500 tnum | 14/18 | +0.03em | Scrubber times, volume % |
| `numeral.xl` | Sans 200 tnum | 56/56 | -0.02em | Volume overlay big number — thin weight so a huge numeral stays airy, echoing the TV's `pair-code` display moment |

Minimums: nothing actionable below 14 sp; nothing at all below 12 sp.

---

## 4. Layout, spacing, thumb zones

The S24 Ultra is tall (19.5:9) and heavy; one-handed, the thumb comfortably owns the bottom
~55% and struggles above the top third. Layout law: **controls sink, information floats.**

- **Grid:** 4 dp base; components snap to 8. Screen gutter 20 dp. Content max-width
  unconstrained (single column).
- **Zones (portrait, top to bottom):**
  - *Status zone* (top ~12%): wordmark, connection pill, mascot slot. Look, don't touch.
    Everything here is also reachable via elements lower down (tapping the pill opens a
    sheet that appears at the bottom).
  - *Context zone* (~28%): now-playing mini card / poster area / volume slider readouts.
    Occasionally touched (tap card to expand), never precision-touched.
  - *Control zone* (bottom ~60%): D-pad, transport, volume, presets, tab bar. All primary
    interaction lives here. The D-pad center sits at ~62-68% of screen height — the
    natural resting arc of a right or left thumb.
- **Touch targets:** 48 dp minimum everywhere; primary remote controls 56-64 dp+. Spacing
  between adjacent destructive/non-destructive actions ≥ 16 dp.
- **Safe areas:** tab bar respects the gesture nav inset (content padding = inset + 8 dp);
  no functional control within 24 dp of the screen's extreme left/right edge curve region.
- **Density:** low. This is a remote, not a dashboard — target 5-7 interactive elements
  visible per screen. Whitespace (blackspace) is the luxury material; on OLED it is
  literally free.

### Screen inventory + comps

Three tabs: **Remote** (default) · **Now Playing** · **Cast** (library/send-to-TV).

```
REMOTE (default tab)                     NOW PLAYING
┌─────────────────────────┐             ┌─────────────────────────┐
│ ᓚᘏᗢ BeanHouse ·REMOTE·  │  status     │  ‹ back        [cast ▸] │
│        (●connected pill)│  zone       │   ┌─────────────────┐   │
│ ┌─────────────────────┐ │             │   │                 │   │
│ │ ▶ Spirited Away     │ │  now-play   │   │   poster/art    │   │
│ │ 0:42:10 ── mini bar │ │  mini card  │   │   16:9 or 2:3   │   │
│ └─────────────────────┘ │             │   └─────────────────┘   │
│                         │             │  Spirited Away   (serif)│
│        ┌───────┐        │             │  2001 · 2h05 · Ghibli   │
│    ┌───┤   ▲   ├───┐    │             │                         │
│    │   │       │   │    │  D-pad      │  0:42:10 ●━━━━──  2:05  │
│    │ ◀ │  OK   │ ▶ │    │  cluster    │      (gold scrubber)    │
│    │   │       │   │    │             │   ⏮   ⏪10   ⏯   10⏩  ⏭ │
│    └───┤   ▼   ├───┘    │             │                         │
│        └───────┘        │             │  PRESETS                │
│   (⌂)   (⮐)   (⋯)      │  home/back  │  (Dialogue+)(Night)(Sub)│
│                         │             │  SUBTITLES              │
│  ⏮   ⏪   ⏯   ⏩   ⏭    │  transport  │  size  A ──●── A        │
│                         │             │                         │
│ 🔇 ──────●──────── 100  │  volume     ├─────────────────────────┤
│      (gold fill)        │             │  Remote │ ▶Now │ Cast   │
│ (Dialogue+)(Night)(Subs)│  presets    └─────────────────────────┘
├─────────────────────────┤
│  Remote │ Now │ Cast    │  tab bar
└─────────────────────────┘

CAST tab: search field, recent-media card rail (reuses TV media-card look:
16:9 art, title, resume line in ember→gold), a "Launch BeanHouse on TV"
hero button pinned above the tab bar when the TV app isn't running.
```

The hero **Launch BeanHouse** button appears on Remote and Cast whenever the receiver
reports the app not running; once running it collapses into the status pill.

---

## 5. Component system

Shared state grammar (every control follows it):

- **Idle:** flat surface fill + warm hairline border, `bh.text` or `bh.text.muted` glyph.
- **Pressed:** scale to 0.96, fill steps up one surface level, glyph shifts to
  `bh.cream.hi`, and a soft ember ripple (`bh.ember.glow`) blooms from the touch point.
  Every remote-command press also fires haptic `CLOCK_TICK` (light) — the tactility is
  half haptic, half visual. Release springs back with slight overshoot (see §6).
- **Active/selected:** ember treatment — `bh.ember.glow` fill + `bh.hairline.strong`
  border tinted ember + glyph/label `#FFD9BE` (the TV's active-nav construction:
  `rgba(230,123,71,.19)` fill + inset ember bar).
- **Disabled:** fill drops to `surface.1` @ 50%, content at `bh.text.faint`, no border.
  Never hidden — a remote's layout must be muscle-memory stable.
- **Focused (keyboard/switch access):** 2 dp `bh.cream.hi` outline, 2 dp offset — the TV's
  focus language verbatim.

### 5.1 D-pad cluster

The centerpiece of the Remote tab. **One circular plate, four wedges, a center OK** — a
single carved object, not five floating buttons (this is the "one product" tell shared
with the TV's chunky focus-driven UI).

- Plate: 264 dp diameter circle, fill `surface.2`, border 1 dp `bh.hairline`, inner shadow
  `inset 0 2px 6px #000 @ 40%` to read as a shallow dish.
- Wedges: 4 quadrant hit zones (each ≥ 90x64 dp effective), separated by 1 dp hairline
  spokes at 12% opacity. Chevron glyphs 28 dp, `bh.text.muted`.
- Center OK: 92 dp circle, fill `surface.3`, 1.5 dp `bh.hairline.strong` border, label-free
  (a 10 dp ember dot at center, like a paw pad). This is the most-pressed control in the
  app; it gets the richest pressed state: fill flashes `bh.ember.deep`, dot blooms to a
  20 dp `bh.ember` circle, haptic `CLOCK_TICK`.
- Wedge pressed: that quadrant fills with an ember-glow gradient toward the rim, chevron
  goes `bh.cream.hi`, plate does NOT scale (only the wedge lights) — keeps the object solid.
- Long-press on wedges = key repeat (400 ms delay, 80 ms interval) with a subtle sustained
  glow, matching TV list scrolling.
- Below the plate: three 48 dp round satellite buttons — Home (⌂), Back (⮐), More (⋯) —
  `surface.1` fill, standard grammar.

### 5.2 Volume

**A horizontal gold slider, not a vertical rocker.** Horizontal because it sits in the
thumb arc above the presets and maps to the scrubber's grammar (this app's rule: *gold
horizontal bar = an amount you drag*).

- Track: 8 dp tall, radius 999, housing `#49352C` (TV meter track), fill
  `linear-gradient(90°, #E67B47, #EFC36D)` — the TV meter's exact ramp.
- Thumb: 24 dp circle, `bh.gold` fill, 2 dp `#FFF7E9` border, shadow `0 2px 10px #000@85%`
  (the TV scrubber thumb, gold instead of ember). Grows to 30 dp while dragging.
- Left cap: mute toggle, 48 dp — muted state swaps the icon, dims the fill to 30% and
  desaturates it (never empties the bar; the level is information the user still needs).
- Right cap: `mono.time` numeric level ("62").
- Drag fires haptics every 5 volume points (`TEXTURE_TICK`); +/- step taps on the track
  ends step by 1. Hardware volume keys also drive it when the app is foregrounded.

### 5.3 Transport row

Five buttons: ⏮ prev · ⏪10 · ⏯ play/pause · 10⏩ · ⏭ next.

- Play/pause: 72 dp circle, **the only always-ember-filled control on the Remote tab** —
  gradient `135° #F09A60 → #DA6A3D` (the TV `.primary` ramp), glyph `#24130C`, shadow
  `0 6px 20px rgba(203,92,45,.25)`. Icon cross-morphs play↔pause (see §6).
- Others: 56 dp circles, `surface.1` fill, hairline border, glyph `bh.text`; the skip
  buttons carry a tiny "10" numeral inside the arc glyph.
- Pressed per shared grammar; skip buttons additionally do a 20° arc-nudge rotation in the
  skip direction (one detail, big tactile payoff).

### 5.4 Hero "Launch BeanHouse" button

- Full-width minus gutters, 64 dp tall, radius 20 dp (TV radius scale: big things = 20+).
- Fill: the primary ember gradient (`135° #F09A60 → #DA6A3D`), text `#24130C` at
  `label.lg`, left-aligned house-cats logo mark 36 dp, right chevron.
- Pressed: gradient darkens to `#B65C37 → #8E432C` + 0.97 scale.
- **Launching state:** the label becomes "Waking the cats…", the logo mark does a gentle
  2° rock, and a gold indeterminate shimmer sweeps the fill once per 1.2 s. On success it
  resolves to a green flash and collapses (see §6).
- This is the only full-bleed saturated surface in the app — it can afford to be loud
  because it appears only when the TV app is off.

### 5.5 Now-playing scrubber + poster card

- **Poster card:** art at native aspect (16:9 or 2:3), radius 20 dp, 1 dp `bh.hairline`
  border, shadow `0 18px 40px #000 @ 45%` (the one non-sheet shadow — it floats over pure
  black like a screen glowing in a dark room, deliberately cinematic). Fallback art: the
  ember-on-espresso gradient tile with a cat-glyph (TV `media-art-fallback`).
- **Scrubber:** track 6 dp (grows to 10 dp on touch), housing `rgba(255,244,226,.22)`,
  fill `linear-gradient(90°, #E67B47, #EFC36D)` — the TV player track verbatim. Buffered
  region: `bh.gold` @ 18%. Thumb 20→28 dp on drag, ember fill, cream border, deep shadow.
- While scrubbing: a time bubble floats above the thumb (`surface.3`, hairline border,
  `mono.time` in `bh.cream.hi` — the TV `#seek-preview` restyled), the poster dims to 60%,
  and times switch to show target/delta ("+2:40"). Haptic tick at each 10-second boundary.
- **Mini card** (Remote tab): 72 dp row — 56x36 dp thumb, title (`label.lg`, 1 line),
  2 dp mini progress bar in the ember→gold ramp along the card's bottom edge (the TV
  `resume-line`). Tapping it slides to Now Playing.

### 5.6 Preset chips (Dialogue Boost, Night Mode, Subtitles…)

- 40 dp tall pills, padding 16/12, `label` type, radius 999.
- Idle: `surface.2` fill + hairline, icon+label `bh.text.muted`.
- Active: `bh.ember.glow` fill, ember-tinted border, label `#FFD9BE`, and a 6 dp ember dot
  replaces… no — the icon itself fills solid ember. (Fill change + icon change: two
  signals, not color-only.)
- Pressed: standard grammar + `CLOCK_TICK`.
- Layout: single horizontal row, scrollable, left-aligned; never wrap to two rows on the
  Remote tab (vertical space is the D-pad's).

### 5.7 Subtitle size control

A stepped slider (not free): 5 detents (XS S M L XL).

- Rail: same gold amount-grammar, but with 4 dp detent ticks in `bh.hairline.strong`.
- Live preview line above it: "The cats are asleep." rendered in the actual subtitle style
  (white on `rgba(0,0,0,.45)` rounded box — the TV's cue overlay spec) scaling in real
  time as you drag. Preview only while the control is touched; fades out 800 ms after.
- Endpoint labels: "A" at 14 sp and "A" at 24 sp, `bh.text.faint`.
- Snapping to a detent: haptic `CLOCK_TICK` + the tick blinks `bh.gold`.

### 5.8 Tab bar

- 64 dp + bottom inset, fill `surface.1` (NOT black — the one persistent surface, so the
  control zone reads as a "deck"), top hairline.
- 3 items: icon 24 dp + `label` text. Idle `bh.text.muted`; active: icon+label ember with
  a 20 dp-wide, 3 dp ember bar *above* the icon — the TV's inset active-edge bar, rotated
  for a bottom bar.
- The Now Playing tab icon is a live element: when something plays, it shows a 3-bar
  micro-equalizer in ember (paused = bars frozen; also announced via a11y state, not
  color-only).

### 5.9 Connection status pill

Top-right. The TV's `receiver-pill`, miniaturized.

- 32 dp tall pill, `caption`-sized bold label, 8 dp dot with an 8 dp glow of its own color.
- States: **Connected** (`bh.green` dot, `bh.green.dim` fill, sage border @ 38%) ·
  **Connecting** (`bh.amber`, dot pulses at 1.2 s — the TV `transfer-pulse` animation) ·
  **Offline** (`bh.red`, `bh.red.dim` fill; label says "TV offline").
- Tap opens a bottom sheet (device picker + diagnostics) — the pill itself is up in the
  no-thumb zone, so it's an entry point, not a control surface.

### 5.10 Toasts

- Bottom-anchored above the tab bar, min 56 dp, radius 16 dp, `surface.3` fill, hairline
  border tinted per severity (default `#6B4D3D`, success `#7F9668`, error `#A85D54` — TV
  toast borders verbatim), text `bh.text` at `label`.
- Enter: 15 dp rise + fade over 200 ms (TV timing). Auto-dismiss 3.5 s; swipe-down kills.
- Max one visible; new replaces old. A remote must never grow a toast stack.

---

## 6. Motion

Character: **a warm mechanical object, not a bouncy app.** Fast, small-distance, spring-
settled. Standard curves: presses `spring(stiffness 700, damping 0.75)`; transitions
`emphasized-decelerate 250 ms` in / `150 ms` out. Honor `prefers-reduced-motion` exactly
like the TV does: everything drops to instant state swaps.

**Animate:**

- *Press feedback* (everything): 0.96 scale down in 80 ms, spring release with ~2%
  overshoot. Ripple in `bh.ember.glow` clipped to shape, 250 ms.
- *Play↔pause morph:* 180 ms path cross-morph on the big transport button; the button's
  ember fill brightens one stop while playing starts.
- *Screen transitions:* tabs cross-fade + 12 dp lateral slide (matching tab order
  direction), 220 ms. Mini-card → Now Playing is a **shared-element** grow of the thumb
  into the poster, 300 ms — the one hero transition in the app.
- *Scrubber:* thumb growth 120 ms; time-bubble follows the thumb with a 40 ms critically-
  damped lag so it feels attached by a soft joint, not welded.
- *Connection state:* the pill cross-fades color over 400 ms; connecting-dot pulse at
  1.2 s (TV `pulse` keyframe). On reconnect, a single sage glow sweep across the pill.
- *Volume overlay* (when hardware keys are used or the TV reports a change): a compact
  pill (surface.3) drops from the top over 180 ms with the `numeral.xl` value + mini gold
  bar, holds 1 s, retracts. Never a full-screen overlay.
- *Launch hero:* the shimmer + logo rock described in §5.4; on connect, the button does a
  120 ms sage flash then collapses vertically (200 ms) as the status pill turns green —
  the two elements visibly hand off.

**Do NOT animate:**

- The D-pad plate (only wedge fills light — the object never moves; remotes don't wobble).
- Layout under a live drag (no reflow while scrubbing/sliding).
- List loading on the Cast tab — fade content in whole; no staggered card choreography.
- Any looping ambient animation while media is playing. The phone must go visually dead
  quiet during playback so the TV owns the room. (Cats included — see §9.)
- The tab bar (no bouncing icons; the ember bar just fades/slides 12 dp between items).

---

## 7. Iconography

- **Set:** Material Symbols **Rounded**, weight 400, optical size 24, filled-when-active
  convention. Rounded matches the soft-radius warm identity; using a standard set keeps
  the native feel and guarantees coverage for cast/CC/etc. Custom glyphs only where the
  brand demands: the **house-cats logo mark**, the **paw-dot** (D-pad OK center), and a
  **paw-print variant of the "remote" tab icon**.
- Stroke/one-tone only, tinted per state grammar. Never multicolor icons.
- Key glyphs: `power_settings_new` (power), `volume_up/down/off` (volume/mute),
  D-pad chevrons (`keyboard_arrow_*`), `play_arrow`/`pause` (morphed pair),
  `replay_10`/`forward_10`, `skip_previous`/`skip_next`, `cast`/`cast_connected`,
  `closed_caption` (filled when subs on), `home`, `arrow_back`, `more_horiz`,
  `rocket_launch`→ **no** — launch uses the logo mark itself, not a rocket. Nothing in
  this app should feel aerospace.
- Sizes: 24 dp standard, 28 dp D-pad chevrons, 32 dp transport glyphs.

---

## 8. Signature details (the "unmistakably BeanHouse" moves)

Two are proposed; both cheap, both load-bearing.

### 8.1 The Hearth Glow

Instead of the TV's baked backdrop image, the phone gets a single **radial ember glow**
anchored bottom-center behind the control zone: a large soft radial gradient
(`radial-gradient(120% 50% at 50% 105%, rgba(230,123,71,.10), rgba(239,195,109,.04) 40%, transparent 70%)`)
painted on the black base. It reads as firelight rising from beneath the controls — the
hearth you're sitting at while the TV plays. It is state-aware in one axis only:
**breathing.** While media plays it holds still and dims to 60%; while paused/idle it
breathes ±20% opacity on a slow 6 s cycle. It is the app's only ambient life, it costs a
handful of barely-lit pixels, and no generic remote has it.

### 8.2 The House Cat (status mascot)

One 40 dp slot beside the wordmark where **one cat lives**, drawn from the TV's art set
(static PNGs, not GIFs):

- Disconnected: **Panther**, sleeping curl (`panther-sleeping`).
- Connecting: **Mushu** mid-parcel-carry pose — the TV's transfer courier, now the
  connection courier.
- Connected + idle: **Coco** sitting, watching.
- Playing: the slot fades the cat to 25% opacity (quiet during the movie, but still home).

State changes cross-fade 400 ms. Tapping the cat = same action as the status pill (opens
the connection sheet) plus a one-frame ear-twitch (2° rotation nudge). This carries the
TV's ambient-cats soul into the phone at a scale that never competes with the remote's
job, and it doubles as glanceable connection state you can read from three feet away.

*(Runner-up, if a third is wanted: scrubber thumb rendered as a tiny paw-pad shape at
drag-time only. Cute, optional, cut first if it reads gimmicky at real size.)*

---

## 9. Token sheet (spec-format summary)

```css
/* BeanHouse Control Panel — dark-only */
--bh-black:#000000;
--bh-surface-1:#17100C; --bh-surface-2:#221711; --bh-surface-3:#2E1F17;
--bh-hairline:rgba(251,226,184,.14); --bh-hairline-strong:rgba(251,226,184,.26);
--bh-scrim:rgba(13,8,7,.88);
--bh-text:#F4E9D4; --bh-text-muted:#BDA995; --bh-text-faint:#8A7867;
--bh-on-ember:#24130C;
--bh-ember:#E67B47; --bh-ember-deep:#8E432C; --bh-ember-glow:rgba(230,123,71,.24);
--bh-gold:#EFC36D; --bh-cream-hi:#FFF3D5;
--bh-green:#A8BD8C; --bh-amber:#EFC36D; --bh-red:#D66F58;
--bh-grad-primary:linear-gradient(135deg,#F09A60,#DA6A3D);
--bh-grad-amount:linear-gradient(90deg,#E67B47,#EFC36D);
--bh-hearth:radial-gradient(120% 50% at 50% 105%,rgba(230,123,71,.10),rgba(239,195,109,.04) 40%,transparent 70%);
--bh-radius-chip:999px; --bh-radius-card:20px; --bh-radius-sheet:24px; --bh-radius-btn:16px;
--bh-press-scale:.96; --bh-dur-press:80ms; --bh-dur-nav:220ms; --bh-dur-state:400ms;
```

Radii ladder: 999 (pills/circles) · 12 (small inner elements) · 16 (buttons) · 20 (cards)
· 24 (sheets/dialogs) — the TV's generous-radius family, one notch tighter for handheld
scale.

---

## 10. Don'ts (guardrails)

- No pure white anywhere except the `bh-cream-hi` press flash and subtitle preview text.
- No blue, no cyan, no purple — the legacy pre-0.5 palette at the top of the TV CSS file
  is dead; nothing from it may leak in.
- No backdrop photo, no blur-glass surfaces (glass needs light behind it; this app is
  built on darkness).
- Gold only ever means "an amount" (volume, progress, buffer) or an eyebrow label.
- Ember never appears on two competing controls in the same viewport at rest (play button
  owns it on Remote; scrubber owns it on Now Playing; hero owns it when present).
- Cats never animate during playback; nothing loops during playback except the paused
  hearth-breath rule in reverse (it *stops*).
- No light theme, no theme toggle, no "auto."
```
