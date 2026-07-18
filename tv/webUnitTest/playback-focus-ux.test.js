'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const css = fs.readFileSync(require.resolve('../css/app.css'), 'utf8');

function functionSource(name) {
  const matches = [...app.matchAll(new RegExp('  function ' + name + '\\([^\\n]+', 'g'))];
  assert(matches.length, `missing ${name}`);
  return matches[matches.length - 1][0];
}

// Root-cause guard: relative seeks route through the debounced previewSeek path
// (HK3), which reveals chrome preserving the current selection rather than forcing
// a back/forward target; button activation cannot perform a second focus reset.
assert(functionSource('seekBy').includes('previewSeek(delta)'));
assert(app.includes("revealPlayerControlsPreservingSelection('timeline')"));
assert(app.includes("if(playing&&['more','back','forward'].indexOf(action)<0)showPlayerControls(action)"));
assert(!functionSource('commitSeek').includes('focusPlayer('));
assert(!functionSource('commitSeek').includes('showPlayerControls('));

// Systemic focus rule: revealing chrome for any action or hardware media key
// must not replace a valid D-pad selection. A preferred control is only a
// fallback when the chrome was hidden or no owned player element is focused.
{
  const selected = { dataset: { player: 'queue' } };
  const controls = {
    classList: { remove() {} },
    setAttribute() {}
  };
  const fallbackCalls = [];
  const context = {
    document: { activeElement: selected, body: { contains: value => value === selected } },
    modalRoot: { contains: value => value === selected, querySelector: () => controls },
    playerChromeVisible: false, playerZone: 'actions', playerActionIndex: 0,
    playerActions: () => [selected], focusPlayer: value => fallbackCalls.push(value),
    resetControlsTimer() {}, updatePlayerUi() {}, subtitleCueElement: () => null, Math
  };
  vm.createContext(context);
  vm.runInContext(`${functionSource('showPlayerControls')}\nthis.show=showPlayerControls;`, context);
  for (const preferred of ['toggle', 'timeline', 'queue', 'more', 'audio', 'subtitles', 'info']) {
    context.show(preferred);
  }
  assert.deepEqual(fallbackCalls, [], 'all control reveals must preserve the selected player control');
  assert.equal(context.playerActionIndex, 0);

  const menuSelection = { dataset: { playerSetting: 'speed' } };
  context.document.activeElement = menuSelection;
  context.document.body.contains = value => value === menuSelection;
  context.modalRoot.contains = value => value === menuSelection;
  context.show('toggle');
  assert.deepEqual(fallbackCalls, [], 'hardware playback events must preserve the highlighted menu option');
  assert.strictEqual(context.document.activeElement, menuSelection);

  context.document.activeElement = null;
  context.modalRoot.contains = () => false;
  context.show('toggle');
  assert.deepEqual(fallbackCalls, ['toggle'], 'hidden chrome may establish an explicit fallback selection');
}

// Menus that intentionally rebuild their DOM must restore the logical action
// that initiated the rebuild. Subtitle delay was the remaining path that fell
// back to the selected subtitle row after every adjustment.
{
  const calls = [];
  const sync = { focus() { calls.push('sync'); } };
  const selected = { focus() { calls.push('selected'); } };
  const first = { focus() { calls.push('first'); } };
  const root = {
    querySelector(selector) {
      if (selector === '[data-subtitle-sync="500"]:not([disabled])') return sync;
      if (selector === '.selected') return selected;
      if (selector === '.track-option:not([disabled])') return first;
      return null;
    }
  };
  const context = {};
  vm.createContext(context);
  vm.runInContext(`${functionSource('focusTrackMenu')}\nthis.focusMenu=focusTrackMenu;`, context);
  assert.strictEqual(context.focusMenu(root, '500'), sync);
  assert.deepEqual(calls, ['sync'], 'subtitle sync rerender restores the same sync control');
  calls.length = 0;
  assert.strictEqual(context.focusMenu(root), selected);
  assert.deepEqual(calls, ['selected'], 'initial track menu focuses the selected track');
  assert(app.includes("openTrackMenu('subtitles',String(button.dataset.subtitleSync))"));
}

{
  const showCalls = [];
  const fallbackCalls = [];
  let focusCount = 0;
  const selected = { dataset: { player: 'queue' }, focus() { focusCount += 1; context.document.activeElement = selected; } };
  const context = {
    document: { activeElement: selected, body: { contains: value => value === selected } },
    modalRoot: { contains: value => value === selected },
    showPlayerControls(value) { showCalls.push(value); },
    focusPlayer(value) { fallbackCalls.push(value); },
    playerActions() { return [selected]; },
    playerZone: 'actions', playerActionIndex: 0,
    Math
  };
  vm.createContext(context);
  vm.runInContext(`${functionSource('revealPlayerControlsPreservingSelection')}\nthis.run=revealPlayerControlsPreservingSelection;`, context);
  context.run('forward');
  assert.equal(focusCount, 1);
  assert.deepEqual(showCalls, [undefined]);
  assert.deepEqual(fallbackCalls, []);
  assert.equal(context.playerActionIndex, 0);

  const menuSelection = { dataset: {}, focus() { context.document.activeElement = menuSelection; } };
  context.document.activeElement = menuSelection;
  context.modalRoot.contains = value => value === menuSelection;
  context.document.body.contains = value => value === menuSelection;
  context.run('back');
  assert.strictEqual(context.document.activeElement, menuSelection, 'menu selection survives media-key seek');

  context.document.activeElement = null;
  context.modalRoot.contains = () => false;
  context.run('timeline');
  assert.deepEqual(fallbackCalls, ['timeline'], 'hidden controls establish the timeline only when no selection exists');
}

{
  let reveal;
  let committed;
  const context = {
    playing: true, playbackId: 'focus-test', scrubTarget: null, scrubWasPlaying: false, playbackStage: 'playing', seekTimer: null,
    webapis: { avplay: {
      getDuration: () => 120000, getCurrentTime: () => 30000, getState: () => 'PLAYING', pause() {},
      seekTo(target, success) { committed = target; success(); }, play() {}
    } },
    hotPathLogsEnabled: false, playbackLog() {}, playbackWarn() {}, playbackPosition: () => 40000, clearSubtitleCue() {},
    updatePlayerUi() {}, revealPlayerControlsPreservingSelection(value) { reveal = value; },
    clearTimeout() {}, setTimeout() { return 1; }, resetControlsTimer() {},
    playbackControllable: () => true, notePlaybackNotControllable() {},
    clampSeekTargetMs: (target, duration) => Math.max(0, duration > 0 ? Math.min(target, duration - 1000) : target),
    Math, Error
  };
  vm.createContext(context);
  vm.runInContext(`${functionSource('previewSeek')}\n${functionSource('commitSeek')}\nthis.preview=previewSeek;this.commit=commitSeek;`, context);
  context.preview(10000);
  assert.equal(reveal, 'timeline');
  assert.equal(context.scrubTarget, 40000);
  context.commit();
  assert.equal(committed, 40000);
}

{
  const seeks = [];
  const shows = [];
  const previews = [];
  const transports = [];
  const selected = { focus() {}, click() {} };
  let menu = null;
  const context = {
    document: { activeElement: selected, querySelector: () => menu },
    Array, playerChromeVisible: true, playerZone: 'actions', playerActionIndex: 0,
    seekBy(delta) { seeks.push(delta); }, acceleratedSeek(key, direction) { return direction * 10000; },
    showPlayerControls(value) { shows.push(value); }, previewSeek(delta) { previews.push(delta); },
    stopPlayback() { transports.push('stop'); },
    setPlayback(value) { transports.push(value ? 'play' : 'pause'); },
    togglePlayback() { transports.push('toggle'); },
    closeTrackMenu() {}, resetControlsTimer() {},
    playerActions: () => [], focusPlayer() {}
  };
  vm.createContext(context);
  vm.runInContext(`${functionSource('handlePlayerKey')}\nthis.handle=handlePlayerKey;`, context);
  context.handle({ keyCode: 412, preventDefault() {} });
  context.handle({ keyCode: 417, preventDefault() {} });
  assert.deepEqual(previews, [-10000, 10000], 'media rewind/fast-forward coalesce through the scrub preview');
  assert.deepEqual(seeks, [], 'media keys must not issue an immediate relative seek per press');

  menu = { dataset: { menu: 'more' }, querySelectorAll: () => [selected] };
  context.handle({ keyCode: 417, preventDefault() {} });
  assert.equal(previews[2], 10000, 'media seek works while More is open without changing its selection');
  for (const keyCode of [415, 19, 10252]) context.handle({ keyCode, preventDefault() {} });
  assert.strictEqual(context.document.activeElement, selected, 'non-terminal menu transport commands preserve the highlighted option');
  context.handle({ keyCode: 413, preventDefault() {} });
  assert.deepEqual(transports, ['play', 'pause', 'toggle', 'stop'], 'hardware transport keys remain global while a player menu is open');

  menu = null;
  context.playerChromeVisible = false;
  context.handle({ keyCode: 37, preventDefault() {} });
  assert.deepEqual(shows, ['timeline']);
  assert.deepEqual(previews.slice(3), [-10000]);

  context.playerChromeVisible = true;
  context.playerZone = 'timeline';
  context.handle({ keyCode: 39, preventDefault() {} });
  assert.equal(previews.at(-1), 10000, 'Right-arrow seek stays in the timeline interaction zone');
  assert.strictEqual(context.document.activeElement, selected, 'Right-arrow seek preserves the selected timeline element');
}

// Render the canonical markup, rather than accepting a late override that
// source-string checks could miss. Professional TV players keep only transport
// and navigation choices persistent; track/display preferences remain in More.
{
  const context = {
    playbackQueue: { items: [], current: null, history: [] }, repeatMode: 'off',
    playbackSpeed: 4, playbackDisplayMode: 'fill', escapeHtml: value => String(value)
  };
  vm.createContext(context);
  vm.runInContext(`${functionSource('playerMarkup')}\nthis.render=playerMarkup;`, context);
  const markup = context.render({ name: 'Movie' });
  const persistentActions = [...markup.matchAll(/<button[^>]+data-player="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(
    persistentActions,
    ['previous', 'back', 'toggle', 'forward', 'next', 'queue', 'more', 'close'],
    'persistent overlay is limited to transport, queue, More and close'
  );
  for (const advanced of ['repeat', 'speed', 'audio', 'subtitles', 'display', 'info']) {
    assert(!persistentActions.includes(advanced), `${advanced} belongs in More instead of persistent chrome`);
  }
}

// The persistent overlay is essential-controls-first; advanced playback
// choices live in a named More menu and the bottom chrome is compact.
assert.equal((app.match(/  function playerMarkup\(/g) || []).length, 1, 'player hierarchy must have one source of truth');
assert(!app.includes('playerMarkupWithState'), 'legacy cluttered player markup must not remain as dead source');
const markupSource = functionSource('playerMarkup');
for (const advanced of ['audio', 'subtitles', 'repeat', 'speed', 'display', 'info']) {
  assert(!markupSource.includes(`data-player="${advanced}"`), `${advanced} belongs in More, not the essential row`);
}
for (const contract of [
  'player-actions player-actions-essential',
  'data-player="toggle"', 'data-player="back"', 'data-player="forward"',
  'data-player="queue"', 'data-player="more"',
  '<h3 id="player-settings-title">Playback options</h3>',
  'data-player-setting="audio"', 'data-player-setting="subtitles"',
  'data-player-setting="repeat"', 'data-player-setting="speed"',
  'data-player-setting="display"', 'data-player-setting="info"'
]) assert(app.includes(contract), `missing essential player contract: ${contract}`);
for (const contract of ['.player-feedback{', '.player-actions-essential{', '.primary-player-action{', '.player-menu[data-menu="more"]']) {
  assert(css.includes(contract), `missing compact player style: ${contract}`);
}

console.log('BeanHouseTV playback focus and essential-overlay UX tests passed');
