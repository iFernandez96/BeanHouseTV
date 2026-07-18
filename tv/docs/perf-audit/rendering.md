# Rendering / compositor audit — BeanHouseTV (Tizen 9, Chromium 120, ARM 32-bit)

Auditor lens: CSS paint/layout/compositor behavior on a weak TV GPU (Samsung
example-tv, 1920x1080 web UI). Sources read in full: `css/app.css`,
`index.html`, `js/app.js`, `js/ambient-cats.js`, `js/home-rails.js`,
`js/spatial-navigation.js`, plus `../SAMSUNG_TV_DEVELOPMENT.md` and
`docs/player-visual-overhaul.md`.

Verdict up front: the CSS itself is mostly TV-sane (focus is border/outline
based with pre-reserved transparent borders, playback hides the whole UI with
`display:none`, `prefers-reduced-motion` has a real kill switch). The two
things that will actually jank this TV are (1) the **full-page
`page.innerHTML` re-render used as the universal update mechanism**, fired per
download-progress callback and per thumbnail completion, and (2) the **ambient
cat GIFs decoding on the CPU inside `filter: drop-shadow()` containers**. The
decorative blur blobs, grain overlay, and modal `backdrop-filter` are the
next tier. Everything else is polish.

---

## 1. Critical: full-page innerHTML re-render as the update primitive

`render()` at `js/app.js:246` does `page.innerHTML = views[route]()` and then
runs roughly fifteen passes over the fresh DOM: `decorateUiIcons`,
`brandify` (called **twice** in the same function — once mid-function, once
near the end, both walking the whole page), `renderLibraryPager`,
`enhanceTransferHistory`, `enhanceTransferQueue`, `enhanceDirectPartials`,
`enhanceScanState`, `enhancePlaybackQueueActions`,
`enhanceNetworkDiagnostics`, `decorateMediaAvailability`, nav re-toggle,
`bindActions`, `bindLibraryViewMenus`, `bindDeviceActions`, `bindLogActions`,
`bindPlaybackQueueActions`, `queueVisibleThumbnails`, focus restore, and both
ambient syncs. There are **72 call sites** of `render(` in `js/app.js`.

Each call is: destroy the entire main-content DOM, HTML-parse a multi-KB
string, style-resolve every node against a stylesheet full of gradients and
50-110px box-shadow blurs (see section 6), full layout, full paint, decode
every poster `<img>` again, then `restoreFocusedControl` which focuses and
`scrollIntoView`s (`js/app.js:195`). On a 1.x GHz ARM TV core this is tens of
milliseconds minimum per call — and it is called in loops:

- **Download progress storm.** The Tizen download listener's `onprogress`
  (`js/app.js:386`) ends with `if(route==='transfers')render('transfers')` —
  a full-page rebuild on *every* progress callback. Tizen fires progress
  multiple times per second on a ~125 Mbps LAN transfer. The same pattern
  repeats for `onpaused` (`js/app.js:386`), the stall timer
  (`js/app.js:710`, every 5 s), and roughly ten more transfer state sites
  (`js/app.js:281, 283, 361, 375, 379, 386, 394, 569`). While the user is
  watching the Transfers screen — the one screen where they stare at a
  progress bar and expect smoothness — the app is tearing down and
  re-parsing the page continuously. This also destroys and re-creates the
  focused button every tick; focus is only kept alive by
  `restoreFocusedControl`, which forces another layout + `scrollIntoView`.

- **Thumbnail trickle storm.** `processTvThumbnail` success path
  (`js/app.js:518`) calls `render(route)` when on library/details, and the
  failure path (`js/app.js:501`) re-renders details. The queue is pumped
  serially with a 40 ms gap (`thumbnailFinished`, `js/app.js:496`). A fresh
  48-item library page therefore triggers up to **48 consecutive full-page
  rebuilds**, each of which re-runs `queueVisibleThumbnails()` and re-decodes
  the 47 posters that already had art. This is the exact "paint storm while
  idle" pattern TVs die on.

The codebase already knows the right pattern and uses it elsewhere:
`updateTransferPill` (`js/app.js:369`) and `paintPreparationProgress`
(`js/app.js:276`) mutate `textContent`/`style.width` in place. Transfer
progress and thumbnail arrival should do the same.

**Fix (highest impact in the whole audit):**
- Add a `paintTransferProgress()` that updates the existing
  `.transfer-bar div` width, rate/ETA text nodes, and phase label in place;
  call it from `onprogress`/`onpaused`/stall instead of `render('transfers')`.
  Fall back to a full `render` only on phase transitions that change the DOM
  shape (queued -> active -> history).
- On thumbnail completion, locate the card by
  `[data-detail="<path>"] img.media-art` and set `src` directly; never
  re-render the page for a poster.
- Deduplicate the double `brandify(page)` in `render()` (`js/app.js:246`).
- Rate-limit any remaining render-on-event site to one per 500 ms.

## 2. Critical: ambient cat GIFs — CPU frame decode inside filtered layers

The decorative cats are **animated GIFs**, not CSS animations
(`js/app.js:124-127`, `sleepingCatMarkup` / `ambientPictureMarkup`). GIF
animation on Chromium is: decode next frame on the main thread, invalidate
the image rect, repaint. There is no compositor path for GIFs — every frame
is a paint. On this TV that cost is multiplied by three aggravators:

- **Six GIFs run simultaneously on the idle Home screen.** The `sleep` scene
  (the default state, 45 s then 40-60 s per cycle, `ambientDuration`,
  `js/app.js:129`) shows three 480 px-wide sleeping-cat GIFs plus three
  `*-zzz.gif` bubbles (`homeAmbientMarkup`, `js/app.js:127`). The Home screen
  — the screen the TV sits on all day — is never paint-idle.
- **The animating images live inside `filter` containers.**
  `.home-sleepers { filter: drop-shadow(0 14px 18px rgba(0,0,0,.38)) }`
  (`css/app.css:458`) wraps all three sleepers; `.home-hero-scene img`,
  `.recent-coco-climb img`, and `.route-ambient img` each carry their own
  `drop-shadow` (`css/app.css:460, 472, 476`). A `drop-shadow` filter forces
  the subtree into an offscreen buffer that must be **re-filtered on every
  GIF frame**: paint frame, blur alpha, composite. Blur is one of the most
  expensive raster ops on a TV GPU/CPU, and here it runs continuously for a
  cosmetic shadow.
- **The scene GIFs are big.** `assets/cats-playfight.gif` is 985 KB /
  39 frames, `cats-red-dot.gif` 894 KB, `cats-wake.gif` 379 KB, all 480x220.
  Decode of a 1 MB multi-frame GIF on a 32-bit ARM core is a visible hitch
  right when the scene fades in (the 0.25 s opacity transition at
  `css/app.css:456` happens while the first frames decode).

Route ambients repeat the pattern outside Home: library gets
`panther-library-patrol.gif` (14 frames) after 10 s idle for 12 s, transfers
gets `mushu-transfer-parcel.gif` (11 frames) after 7 s (`syncRouteAmbient`,
`js/app.js:142`), both painted over/behind live UI with a drop-shadow filter.

Credit where due — the lifecycle engineering is genuinely good:
`ambient-cats.js` is a pure timer state machine with no DOM; scenes are
strictly sequenced (only one scene GIF animates at a time); `src` is removed
350 ms after deactivation to stop decode (`applyAmbientScene`,
`js/app.js:134`); everything is torn down on hidden/playback/route change
(`syncAmbientDirector`, `js/app.js:138`; `suspendAmbientForPlayback`,
`js/app.js:137`); and `prefers-reduced-motion` swaps every GIF for a PNG via
`<picture>` (`js/app.js:124`) and disables route ambients
(`css/app.css:484`). Nothing paints over the video plane during playback —
`.playing` hides the whole shell and scenes with `display:none!important`
(`css/app.css:113-115`). The *idle* cost is the problem, not leakage into
playback.

**Fix:**
- Bake the drop-shadows into the GIF/PNG frames (or just delete them) and
  remove all four `filter: drop-shadow` rules
  (`css/app.css:458, 460, 472, 476`). This alone removes the per-frame
  blur-filter re-raster and is a one-line-each change.
- During `sleep`, animate at most the three tiny zzz GIFs (~68 px,
  12-14 KB) and use the static `-sleeping.png` cats. The `<picture>`
  fallback plumbing needed for this already exists.
- Cap scene GIFs at ~15 fps and re-encode; `cats-playfight.gif` at 39 frames
  is the worst offender. Target under 300 KB per scene.
- Consider a "calm cats" toggle in Settings that forces the reduced-motion
  path on TV without relying on the system preference.

## 3. High: decorative full-screen paint layers

- **Blur blobs.** `.ambient { filter: blur(120px) }` on a 640x640 and a
  480x480 fixed circle (`css/app.css:5-7`), re-tinted and bumped to
  `blur(135px)` at `css/app.css:149`. A 120-135 px Gaussian blur is an
  enormous raster job with a huge bleed surface; on init (and any time the
  layer is invalidated) the TV rasterizes what is effectively a
  ~900x900 blurred texture per blob. They are static, so the steady-state
  cost is texture memory rather than per-frame work, but they inflate first
  paint and every compositor re-raster.
- **Grain overlay.** `.ambient-grain` (`css/app.css:149`,
  `index.html:11`) is a full-viewport fixed element painted with a 4 px
  repeating radial-gradient at `opacity:.035` — a full 1920x1080 pattern
  raster (and an extra full-screen layer to composite) for an effect that is
  3.5% visible on a TV across the room.
- **Body background** stacks a radial gradient over a linear gradient
  (`css/app.css:149`).

**Fix:** replace all three with one pre-rendered JPEG/PNG background image on
`body` (blobs, grain, and gradient baked in). One decoded texture, zero
filter work, two fewer fixed layers, and it frees `index.html:11` entirely.

- **Modal backdrop blur.** `.modal-backdrop{...backdrop-filter:blur(8px)}`
  (`css/app.css:159`). `backdrop-filter` forces the compositor to read back
  and blur everything behind the backdrop **every frame the backdrop or its
  backdrop content changes** — and on Home the sleeping-cat GIFs keep
  animating behind the modal, so this blur re-runs continuously while any
  dialog is open. On a TV GPU this is one of the most expensive single
  properties available. **Fix:** delete it; the `rgba(13,8,7,.82)` scrim is
  free and visually sufficient at 10 ft. Also pause the ambient director
  while a modal is open (it currently only pauses for hidden/playback/route,
  `js/app.js:138`).

## 4. High: player UI timer mutates layout over the video plane

Playback compositing itself is correctly designed: `.playing` sets the body
transparent and `display:none`s the shell, sidebar, blobs, grain, and cat
scenes (`css/app.css:113-115`), so the AVPlay video plane shows through with
no web repaint on top. Controls hide via `opacity/visibility` with a 0.18 s
opacity transition (`css/app.css:120-121, 183-193`) — compositor-friendly.

But `updatePlayerUi` (`js/app.js:632`) runs on a **500 ms interval for the
whole playback session** (`setInterval(updatePlayerUi,500)`,
`js/app.js:640`) and unconditionally writes:
`textContent` x3, `style.width` on `#player-progress`, `style.left` on
`#player-thumb`, and three `aria-value*` attributes — even while the controls
are `hidden-controls`. Because hiding uses `visibility:hidden` rather than
`display:none`, the subtree still participates in layout, so every tick
invalidates style + layout of the controls grid while a movie is playing.
Chromium can often skip the paint (visibility hidden), but the style/layout
recalc and the raf-scheduled compositor commit still run at 2 Hz for the
entire film, on the same main thread AVPlay events and the 5 s checkpoint
timer (`js/app.js:709`) share.

`style.left` on `#player-thumb` (`css/app.css:128-129`) is also a
layout-inducing property on an absolutely positioned element; `transform:
translateX()` would be repaint/composite-only when controls are visible.

**Fix:** at the top of `updatePlayerUi`, bail out of all DOM writes when
`!playerChromeVisible` (keep only the resume-position bookkeeping at the
bottom of the function); call `updatePlayerUi()` once inside
`showPlayerControls` so the numbers are fresh on reveal. Move the thumb with
`transform:translateX` instead of `left`.

Minor, deliberate, fine: the forced sync layout `document.body.offsetWidth`
in `openPlayer` (`js/app.js:640`) is a one-shot flush before AVPlay takes the
plane.

## 5. Medium: focus/selection styles for D-pad movement

The good: every focusable pre-reserves its border
(`border:2px solid transparent`, `css/app.css:50, 92, 101, 133`), so focus
never changes box size -> **no layout on focus change anywhere**. The player
overhaul explicitly removed scale from player actions and uses a fixed-size
outline + halo (`css/app.css:302-310`, `docs/player-visual-overhaul.md`) —
that is the model the rest of the app should follow. Track options and
player controls: repaint-only. Correct.

The bad — everything outside the player still moves or scales on focus:

- `.media-card:focus { transform:scale(1.035); box-shadow:0 10px 35px ... }`
  (`css/app.css:93`), rethemed with `0 22px 48px` shadow at
  `css/app.css:158`. Every D-pad step in the library grid rasters a ~330x260
  poster card at a new scale plus a 48 px-blur shadow. Without `will-change`
  (there is **zero** `will-change`/`translateZ` in the codebase) Chromium
  may promote on the fly (layer churn: allocate texture, raster, then drop
  it when focus leaves) or repaint in place — both are jank sources when the
  user holds a direction key and focus moves 5-10 times per second.
- `.primary,.secondary,.tile,.toggle-row:focus { transform:scale(1.025) }`
  (`css/app.css:53`) — same pattern on every button in the app.
- `.nav-item:focus { transform:translateX(7px); box-shadow:0 0 0 5px..., 0
  13px 32px... }` with a `transition: transform .14s, background .14s,
  border-color .14s` (`css/app.css:15, 151`) — the .14 s transition means
  ~8-9 consecutive repaint frames (moving element + two shadows) per sidebar
  step, and background-color transitions are always repaint-per-frame.

**Fix:** apply the player-overhaul rule globally — focus is border/outline
color + background swap only, no `transform`, no transition on
transform/background. If a scale affordance is wanted on cards, promote the
card art once (`will-change:transform` on `.media-card` — 48 cards x
~330x186 is an acceptable, bounded layer budget) or drop the scale.

Focus movement machinery (`focusMove`, `js/app.js:682`): every keypress does
a document-wide `querySelectorAll('button,input')`, filters by
`getBoundingClientRect()` per item, then `spatial-navigation.js:select` reads
one more rect per candidate. All reads happen before any write, so this is
one forced layout + O(n) rect reads per keypress (~60 items on library) —
acceptable, but caching the candidate list per render generation would make
held-key repeats cheaper. `scrollIntoView({block:'nearest'})`
(`js/app.js:682, 195`) is instant (no smooth scrolling) — correct for TV.
`repeatedRemoteKey` (`js/app.js:683`) suppresses sub-300 ms repeats — good,
that is an existing paint-storm guard.

## 6. Medium: scrolling model and image decode

- There are no horizontal rails; Home uses fixed two-column grids
  (`css/app.css:43-49`), Library is a `.library-grid` with
  `max-height:650px; overflow-y:auto` (`css/app.css:91`), scrolled implicitly
  by focus `scrollIntoView`. Native overflow scroll of a non-promoted div on
  old Chromium repaints the scroller contents on every scroll step; with
  4-per-row poster cards + per-card shadows that is a wide repaint per grid
  row step. Pagination at 48 items (plus source paging) keeps the DOM
  bounded — good. If grid scroll shows jank on-device, promote the scroller
  (`will-change: transform` on `.library-grid`) or paginate to a no-scroll
  page size; do not switch to transform-scrolling given spatial-navigation
  relies on real rects.
- `home-rails.js` is pure cutoff arithmetic, zero DOM — no rendering cost.
- Poster images: TV-generated thumbnails come from the Samsung content API
  at native thumbnail size (small), remote posters from
  `/thumbnail?...` (`js/app.js:184-186`) with no size parameter visible —
  whatever the sender emits is decoded at full size and scaled to ~330x186.
  No `<img decoding="async">` and no `loading="lazy"` anywhere, so all 48
  posters decode as part of the innerHTML parse/paint. Combined with the
  render storms in section 1, the same posters are re-decoded dozens of
  times per page fill (Chromium's decoded-image cache on a 32-bit TV is
  small and evicts aggressively). **Fix:** add `decoding="async"` to
  `.media-art` markup, and fix section 1 so decodes happen once.
- `aspect-ratio:16/9` on `.media-art` (`css/app.css:94`) is supported on
  Chromium 120 and correctly prevents layout shift on image load — good.

## 7. Low-medium: paint-cost inventory (gradients, shadows, fonts)

Individually fine, but the entire theme is painted with the expensive end of
the CSS toolbox, and section 1 repaints all of it constantly:

- Layered gradients on nearly every surface: panels
  (`css/app.css:155`), hero (three stacked radial/linear gradients via
  `:before`/`:after`, `css/app.css:32-33, 153`), buttons, meters, player
  gradient scrim (`css/app.css:188`).
- Box-shadow blur radii of 55-110 px: panels `0 18px 55px`
  (`css/app.css:155`), modal `0 38px 110px` (`css/app.css:159`), hero
  `0 24px 70px` (`css/app.css:153`), sidebar `24px 0 70px`
  (`css/app.css:150`), toasts `0 18px 55px` (`css/app.css:143`). Every
  full-page render re-rasters all of these.
- `text-shadow` on player title (`css/app.css:122, 205`) and hero — small
  surfaces, fine.
- Fonts: `"Avenir Next","Trebuchet MS",Arial` and Georgia serif headings —
  neither Avenir Next nor Georgia ships on Tizen, so this resolves to
  whatever Samsung maps (SamsungOne/Arial-alike, generic serif). No webfont
  download (good — no FOUT/refetch), no perf issue, but the rendered look on
  the device differs from the design; verify on hardware.
- The `@media (prefers-reduced-motion:reduce)` global kill
  (`css/app.css:164, 416, 484`) zeroes all animation/transition durations —
  an excellent existing escape hatch.

**Fix (cheap wins):** flatten panel/tile backgrounds to solid colors + 1px
borders on the Library route (the most re-rendered screen), and halve the
big shadow radii. At 10 ft nobody can tell 110 px blur from 40 px.

## 8. Low: misc

- `#page` has `aria-live="polite"` (`index.html:27`). Every
  `page.innerHTML` swap makes Chromium diff the entire main region as a live
  region announcement candidate. Scope aria-live to small status elements
  (the receiver pill already does this correctly, `index.html:26`).
- `.transfer-pulse` (`index.html:26`, `css/app.css:29-30`): infinite 1.2 s
  keyframe animating `opacity` + `transform:scale(.75)` on an 11 px dot that
  carries a `box-shadow: 0 0 14px` glow. Opacity/transform are the right
  properties, but a shadowed element without its own layer repaints its glow
  every frame on old compositors. It only runs while a transfer exists and
  is `display:none` during playback (shell hidden, `css/app.css:114`) —
  contained, but make the keyframe opacity-only and it becomes fully
  composited: `@keyframes pulse { 50% { opacity:.42 } }`.
- Spinners (`css/app.css:111-112, 119`) rotate via transform — correct
  property; the buffering spinner over video is bounded to buffering states.
- The 10 s log flush (`js/app.js:712`), 5 s stall timer, and 5 s checkpoint
  timer are non-rendering; fine.
- `views[route]()` string building on a 364 KB script with 5 KB single lines
  is parse-once — no runtime cost, just unreviewable.

---

## Ranked fix list

1. **Stop full-page renders for in-place data changes** — transfer
   `onprogress`/`onpaused`/stall (`js/app.js:386, 710`) and thumbnail
   completion (`js/app.js:518`) must patch existing DOM (bar width, text,
   img src), mirroring `updateTransferPill`/`paintPreparationProgress`.
   Remove the duplicate `brandify` in `render()` (`js/app.js:246`).
   Biggest single smoothness win in the app.
2. **Guard `updatePlayerUi` behind `playerChromeVisible`**
   (`js/app.js:632, 640`) so hidden controls cause zero style/layout work
   during playback; refresh once on reveal. Move `#player-thumb` with
   `transform` instead of `left` (`css/app.css:128-129`).
3. **Defang the ambient cats**: remove the four `drop-shadow` filter rules
   around animating GIFs (`css/app.css:458, 460, 472, 476`); sleep scene =
   static cat PNGs + animated zzz only; re-encode scene GIFs (playfight
   985 KB/39 frames) to <300 KB, ~15 fps.
4. **Replace `.ambient` blur blobs + `.ambient-grain` + body gradients with
   one baked background image** (`css/app.css:5-7, 149`; `index.html:11`).
5. **Delete `backdrop-filter:blur(8px)`** from `.modal-backdrop`
   (`css/app.css:159`) and pause the ambient director while a modal is open
   (`js/app.js:138`).
6. **Remove focus transforms/transitions outside the player**: no
   `scale(1.035)`/`scale(1.025)`/`translateX(7px)` on focus
   (`css/app.css:15, 53, 93, 151, 158`); adopt the player's fixed-size
   outline+halo pattern everywhere.
7. **Add `decoding="async"` to poster imgs** and rely on fix 1 to make
   decodes once-per-page instead of once-per-render-storm.
8. **Flatten Library-route surface styling** (solid fills, <=40 px shadow
   blurs) since it is the most repainted screen
   (`css/app.css:155, 158, 159`).
9. **Make `.transfer-pulse` opacity-only** (`css/app.css:30`) and scope
   `aria-live` off `#page` (`index.html:27`).
10. Optional on-device follow-up: if grid scroll janks after 1-8, promote
    `.library-grid` with `will-change:transform`; do not add speculative
    `will-change` anywhere else — the current zero-promotion baseline is the
    right default for a layer-starved TV compositor.
