'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');

const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const matrix = fs.readFileSync(require.resolve('../docs/cycle-5-loop-3-tv-discrepancy.md'), 'utf8');

function functionSource(name) {
  const matches = [...app.matchAll(new RegExp('  function ' + name + '\\([^\\n]+', 'g'))];
  assert(matches.length, `missing ${name}`);
  return matches[matches.length - 1][0];
}

const markup = functionSource('playerMarkup');
const playerKeys = functionSource('handlePlayerKey');
assert.equal((app.match(/  function playerMarkup\(/g) || []).length, 1, 'player markup must have one source of truth');
assert.equal((app.match(/playerMarkup=function/g) || []).length, 0, 'player markup must not be replaced after declaration');
assert(!app.includes('playerMarkupWithState'), 'legacy cluttered renderer must be removed');
for (const essential of ['previous', 'back', 'toggle', 'forward', 'next', 'queue', 'more', 'close']) {
  assert(markup.includes(`data-player="${essential}"`), `missing essential ${essential} control`);
}
for (const advanced of ['audio', 'subtitles', 'repeat', 'speed', 'display', 'info']) {
  assert(!markup.includes(`data-player="${advanced}"`), `${advanced} must not return to the base overlay`);
  assert(app.includes(`data-player-setting="${advanced}"`), `${advanced} must remain discoverable in More`);
}
assert(markup.includes('←/→ Seek · Select Play/Pause · More for tracks and playback options'));
assert(app.includes('function revealPlayerControlsPreservingSelection(fallback)'));
assert(app.includes("if(key===412)previewSeek(acceleratedSeek(key,-1));else if(key===417)previewSeek(acceleratedSeek(key,1));"));
assert(app.includes("if(playing&&['more','back','forward'].indexOf(action)<0)showPlayerControls(action)"));
assert(!functionSource('commitSeek').includes('focusPlayer('));
for (const contract of [
  'if(key===413)stopPlayback(false)',
  'else if(key===415)setPlayback(true)',
  'else if(key===19)setPlayback(false)',
  'else if(key===10252)togglePlayback()',
  'else if(key===412)previewSeek(',
  'else if(key===417)previewSeek('
]) assert(playerKeys.includes(contract), `player menus must honor global transport: ${contract}`);
assert(functionSource('showPlayerControls').includes('preferred&&!preserve'), 'all player-control callers must preserve a valid current selection');
assert(app.includes("openTrackMenu('subtitles',String(button.dataset.subtitleSync))"), 'subtitle sync rerender must preserve its logical control');

// Page-level queue removal must preserve spatial context just like the
// in-player queue. The helper uses display order, including reversed/bounded
// history, and chooses a deterministic surviving neighbor.
{
  const vm = require('node:vm');
  const context = {};
  vm.createContext(context);
  vm.runInContext(`${functionSource('queueRemovalFocus')}\nthis.nextFocus=queueRemovalFocus;`, context);
  const state = {
    items: [{ queueId: 'a' }, { queueId: 'b' }, { queueId: 'c' }],
    history: [{ queueId: 'h1' }, { queueId: 'h2' }, { queueId: 'h3' }]
  };
  assert.deepEqual({ ...context.nextFocus(state, 'b', false) }, { queueId: 'c', action: 'remove' });
  assert.deepEqual({ ...context.nextFocus(state, 'c', false) }, { queueId: 'b', action: 'remove' });
  assert.deepEqual({ ...context.nextFocus(state, 'h2', true) }, { queueId: 'h1', action: 'remove-history' });
  assert.equal(context.nextFocus({ items: [{ queueId: 'only' }], history: [] }, 'only', false), null);
}
assert(app.includes('if(historyFocus)focusQueueControl(historyFocus.queueId,historyFocus.action);else focusFirst()'));
assert(app.includes("if(action==='remove-current'&&next.current)focusQueueControl(next.current.queueId,'play')"));

for (let index = 1; index <= 24; index += 1) {
  assert(matrix.includes(`C5D-${String(index).padStart(2, '0')}`), `missing discrepancy row ${index}`);
}
for (const id of ['C5D-C1', 'C5D-C2', 'C5D-C3']) assert(matrix.includes(id));
for (const heading of ['Explicit player/focus re-audit', 'Mandatory post-fix re-audit', 'Verification']) {
  assert(matrix.includes(`## ${heading}`), `missing ${heading} evidence`);
}

console.log('BeanHouseTV Cycle 5 Loop 3 discrepancy contracts passed');
