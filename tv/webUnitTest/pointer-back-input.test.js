'use strict';

// Cycle 7 #17 (Back-in-player layer decision) + #15 (pointer/cursor input).
// Fable rulings: Back removes exactly one visible layer (menu > scrub preview >
// chrome > stop); STOP (413) bypasses the decision; hover-to-focus only after a
// significant real pointer move; timeline click seeks via seekToMs('pointer').

const assert = require('node:assert/strict');
const fs = require('node:fs');

const parity = require('../js/media-parity.js');
const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');

function functionSource(name) {
  const matches = [...app.matchAll(new RegExp('  function ' + name + '\\([^\\n]+', 'g'))];
  assert(matches.length, `missing ${name}`);
  return matches[matches.length - 1][0];
}

// --- playerBackAction: full truth table + strict precedence ------------------
{
  const cases = [
    [{ menuOpen: false, scrubbing: false, chromeVisible: false }, 'stop'],
    [{ menuOpen: false, scrubbing: false, chromeVisible: true }, 'dismiss-chrome'],
    [{ menuOpen: false, scrubbing: true, chromeVisible: false }, 'scrub-cancel'],
    [{ menuOpen: false, scrubbing: true, chromeVisible: true }, 'scrub-cancel'],
    [{ menuOpen: true, scrubbing: false, chromeVisible: false }, 'menu-return'],
    [{ menuOpen: true, scrubbing: false, chromeVisible: true }, 'menu-return'],
    [{ menuOpen: true, scrubbing: true, chromeVisible: false }, 'menu-return'],
    [{ menuOpen: true, scrubbing: true, chromeVisible: true }, 'menu-return']
  ];
  for (const [state, expected] of cases) {
    assert.equal(parity.playerBackAction(state), expected, JSON.stringify(state));
  }
  assert.equal(parity.playerBackAction(), 'stop', 'missing state fails safe to stop');
  assert.equal(parity.playerBackAction({}), 'stop');
}

// --- createPointerIntentTracker: significance + staleness --------------------
{
  const tracker = parity.createPointerIntentTracker({ moveThresholdPx: 8, staleMs: 300 });
  assert.equal(tracker.hoverAllowed(1000), false, 'no movement yet -> hover denied');
  assert.equal(tracker.observeMove({ x: 100, y: 100, now: 1000 }), true, 'first-ever move admits');
  assert.equal(tracker.hoverAllowed(1100), true, 'fresh significant move admits hover');
  assert.equal(tracker.observeMove({ x: 103, y: 103, now: 1200 }), false, 'sub-threshold jitter rejected');
  assert.equal(tracker.hoverAllowed(1201), true, 'jitter does not revoke a fresh admission');
  assert.equal(tracker.hoverAllowed(1400), false, 'admission expires after staleMs');
  assert.equal(tracker.observeMove({ x: 120, y: 100, now: 2000 }), true, 'significant move re-admits');
  assert.equal(tracker.hoverAllowed(2300), true, 'boundary: exactly staleMs still admits');
  assert.equal(tracker.hoverAllowed(2301), false);
  assert.equal(tracker.observeMove({ x: NaN, y: 10, now: 2400 }), false, 'non-finite coords rejected');
  const defaults = parity.createPointerIntentTracker();
  assert.equal(defaults.observeMove({ x: 0, y: 0, now: 5 }), true, 'defaults work without options');
}

// --- timelineSeekTarget: ratio math + clamped edges --------------------------
{
  assert.equal(parity.timelineSeekTarget(500, 100, 800, 60000), 30000, 'mid-track click -> midpoint');
  assert.equal(parity.timelineSeekTarget(0, 100, 800, 60000), 0, 'click left of track clamps to 0');
  assert.equal(parity.timelineSeekTarget(2000, 100, 800, 60000), 59000, 'click right of track clamps to duration-1s');
  assert.equal(parity.timelineSeekTarget(500, 100, 0, 60000), null, 'zero-width track -> null');
  assert.equal(parity.timelineSeekTarget(500, 100, 800, 0), null, 'unknown duration -> null');
  assert.equal(parity.timelineSeekTarget(NaN, 100, 800, 60000), null, 'non-finite clientX -> null');
  assert.equal(parity.timelineSeekTarget(900, 100, 800, 60000), 59000, 'track end respects clampSeekTarget');
}

// --- app.js wiring: Back decision replaces the old unconditional stop --------
assert(!app.includes('if(key===10009||key===413){stopPlayback(false);return;}'),
  'old Back branch (Back always stopped playback) must be gone');
assert(app.includes('if(key===413){stopPlayback(false);return;}if(key===10009){handlePlayerBack(null);return;}'),
  'STOP stays unconditional and decoupled from Back');
assert(app.includes('else if(key===10009)handlePlayerBack(menu);return;'),
  'Back inside a player menu routes through the same decision function');

const backSource = functionSource('handlePlayerBack');
assert(backSource.includes('playerBackAction'), 'handlePlayerBack consults the pure decision');
assert(backSource.includes("'back_key_decision'"), 'Back decision is structured-logged');
assert(backSource.includes('chrome_visible:chromeVisible'), 'chrome visibility captured before mutation');
assert(backSource.includes("action==='dismiss-chrome')hidePlayerControls()"),
  'overlay-visible Back dismisses the overlay, does not navigate');

const cancelSource = functionSource('cancelScrubPreview');
assert(!cancelSource.includes('commitSeek'), 'Back during scrub aborts, never commits the seek');
assert(cancelSource.includes('clearTimeout(seekTimer)'), 'pending commit timer is cancelled');
assert(cancelSource.includes("'scrub_canceled'"), 'scrub cancel is structured-logged');

// --- app.js wiring: pointer input ------------------------------------------
assert(app.includes("createPointerIntentTracker({moveThresholdPx:8,staleMs:300})"),
  'pointer intent tracker instantiated with ruled thresholds');
const mousemoveLine = app.split('\n').find((line) => line.includes("addEventListener('mousemove'"));
assert(mousemoveLine, 'mousemove listener present');
assert(mousemoveLine.includes('revealPlayerControlsPreservingSelection'),
  'pointer motion reveals chrome through the focus-preserving path');
assert(mousemoveLine.includes("'pointer_chrome_reveal'"), 'chrome reveal is structured-logged');
assert(mousemoveLine.includes('resetControlsTimer()'), 'pointer motion keeps visible chrome alive');
const mouseoverLine = app.split('\n').find((line) => line.includes("addEventListener('mouseover'"));
assert(mouseoverLine, 'mouseover listener present');
assert(mouseoverLine.includes('hoverAllowed'), 'hover-to-focus gated on real pointer intent');
assert(!mouseoverLine.includes('scrollIntoView'), 'hover focus must not scroll under the cursor');
assert(mouseoverLine.includes('preventScroll'), 'hover focus uses preventScroll');
assert(mouseoverLine.includes("'pointer_focus'"), 'hover focus is structured-logged');
assert(mouseoverLine.includes("button:not([disabled]),input:not([disabled])") ||
  app.includes("function pointerFocusTarget(node){while(node&&node!==document){if(node.matches&&node.matches('button:not([disabled]),input:not([disabled])'))"),
  'hover uses the same focusable selector as spatial navigation');

// Timeline click-to-seek flows through seekToMs with the pointer kind.
const bindSource = functionSource('bindPlayerActions');
assert(bindSource.includes("seekToMs(pointerTarget,'pointer')"), 'timeline click seeks via seekToMs');
assert(bindSource.includes('timelineSeekTarget'), 'click ratio math lives in media-parity');
assert(bindSource.includes('event.clientX||event.clientY'), 'synthetic zero-coordinate clicks fall back');
assert(app.includes("function seekToMs(ms,kind)"), 'seekToMs accepts a seek kind');
assert(functionSource('commitSeek').includes('kind=scrubKind'), 'commitSeek logs the initiating kind');
assert(!app.includes("kind:'timeline',"), 'no hardcoded timeline kind left in seek logs');

// No new visual language: pointer support must not introduce hover styling.
const css = fs.readFileSync(require.resolve('../css/app.css'), 'utf8');
assert(!css.includes(':hover'), 'no :hover CSS — focus ring stays the single selection state');

console.log('pointer-back-input: all assertions passed');
