'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');

const css = fs.readFileSync(require.resolve('../css/app.css'), 'utf8');
const marker = '/* Player chrome — cinematic, remote-first, and intentionally quiet. */';
const start = css.lastIndexOf(marker);
assert(start >= 0, 'canonical player chrome section is missing');
const player = css.slice(start);

function includes(contract, message) {
  assert(player.includes(contract), message || `missing player visual contract: ${contract}`);
}

// The video remains the dominant surface: chrome uses TV-safe side margins and
// a bottom-weighted cinematic gradient instead of an opaque full-screen panel.
includes('padding:132px 5.2vw 42px;', 'player controls must remain inside the 5% TV safe area');
includes('background:linear-gradient(180deg,transparent 0,rgba(8,5,4,.18) 13%,rgba(10,6,5,.84) 43%,rgba(10,6,5,.985) 100%);');
includes('max-width:72vw;', 'long titles must not overrun player utilities');
includes('text-overflow:ellipsis;');

// The five transport actions occupy a genuinely centered cluster. Queue,
// More, and Close remain available without visually competing with playback.
includes('grid-template-columns:repeat(5,max-content);');
includes('justify-content:center;');
includes('.player-action[data-player="queue"],\n.player-action[data-player="more"],\n.player-action[data-player="close"]{');
includes('position:absolute;');
includes('.player-action[data-player="queue"]{right:248px;min-width:170px}');
includes('.player-action[data-player="more"]{right:124px}');
// Ten-foot type: the right-hand utilities are sized for 24 px labels, so each
// one starts a full button width (112 px) plus a 12 px gap after the last.
includes('min-width:112px;');
includes('.player-action[data-player="close"]{right:0;color:rgba(255,220,207,.72)}');

// Focus is a fixed-size ring. It must never scale or translate an item because
// that reads as a selection jump on a ten-foot TV interface.
includes('outline:3px solid #fff3d5;');
includes('outline-offset:2px;');
includes('transform:none;');
const focusBlock = player.match(/\.player-actions-essential \.player-action:focus\{([^}]+)\}/);
assert(focusBlock, 'player focus block is missing');
assert(!/scale|translate/.test(focusBlock[1]), 'player focus must not move or resize the selected control');
const menuFocusBlock = player.match(/\.track-option:focus\{([^}]+)\}/);
assert(menuFocusBlock, 'options focus block is missing');
assert(!/scale|translate/.test(menuFocusBlock[1]), 'options focus must not move or resize the selected row');

// Remote targets are at least 64 px high, while Play/Pause receives the one
// intentional primary emphasis. Disabled controls cannot look actionable.
includes('height:64px;');
includes('height:72px;');
includes('min-width:142px;');
includes('.player-action:disabled,\n.player-action:disabled:focus{');
includes('color:rgba(255,246,231,.27);');

// Permanent shortcut prose was competing with playback status. The status
// remains live and visible; the long instruction string does not persist.
includes('.player-feedback>span:last-child{display:none}');
includes('.player-status{');

// Timeline and More states are legible, selected state differs from focus,
// and reduced-motion preferences cover the new transitions.
includes('.player-scrubber:focus{');
includes('background:rgba(255,242,214,.09);');
includes('.track-option.selected{');
includes('box-shadow:inset 3px 0 #efc36d;');
includes('@media (prefers-reduced-motion:reduce){');
includes('.player-controls,.player-actions-essential .player-action{transition:none!important}');

console.log('BeanHouseTV cinematic player visual hierarchy tests passed: 32 assertions');
