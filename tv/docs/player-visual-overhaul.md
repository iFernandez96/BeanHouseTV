# Player visual overhaul

## Reported problem

Playback controls looked busy and the highlighted action appeared to jump or
reset after interaction. The video did not have a strong enough visual priority.

## Root cause and supporting evidence

The canonical markup already keeps advanced audio, subtitle, repeat, speed,
display, and information actions in **More**. The remaining visual problem was
in the cascade:

- all eight persistent actions shared almost identical size, fill, and text
  weight, so utilities competed with Play/Pause;
- the third of eight controls was Play/Pause, which placed it left of the visual
  center even though it is the primary action;
- `.player-action:focus` used `transform:scale(1.05)`, so every focus or activation
  repaint visibly changed the selected control's footprint;
- the always-visible remote shortcut sentence competed with the live playback
  status and timeline;
- the base player declarations and later BeanHouse overrides each changed the
  same padding, focus, and color properties, producing an inconsistent hierarchy.

The issue is easiest to trigger when moving across the bottom row and pressing
Select, rewind, or fast-forward: focus repaint plus the scale transform looks like
a toolbar jump. The functional focus-preservation tests cover actual focus
identity separately; this visual fix removes the false movement signal.

## Fix

The final player-specific cascade is now one explicit remote-first layer:

- 5.2vw side padding keeps chrome inside a standard TV safe area;
- a bottom-weighted gradient leaves the video dominant;
- Previous, −10s, Play/Pause, +10s, and Next form an exactly centered five-item
  transport cluster;
- Queue, More, and Close are a quieter, separately positioned utility group;
- every remote target is at least 64 px high and Play/Pause is the only 72 px
  primary target;
- focus uses a high-contrast fixed-size outline and halo, with no scale or
  translation;
- disabled states are visibly unavailable and cannot inherit a focus halo;
- the permanent shortcut sentence is hidden while the live status remains;
- the timeline and More panel use distinct focus, selected, disabled, and seek
  preview states;
- new player transitions honor reduced-motion preferences.

## Verification

`webUnitTest/player-visual-hierarchy.test.js` locks the safe area, centered
transport layout, utility separation, 64 px targets, fixed-size focus ring,
disabled state, reduced clutter, timeline treatment, options states, and reduced
motion behavior.
