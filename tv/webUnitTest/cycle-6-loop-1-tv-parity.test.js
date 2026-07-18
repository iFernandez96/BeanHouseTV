'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const report = fs.readFileSync(require.resolve('../docs/cycle-6-loop-1-tv-parity.md'), 'utf8');

function functionSource(name) {
  const match = app.match(new RegExp('  function ' + name + '\\([^\\n]+'));
  assert(match, `missing ${name}`);
  return match[0];
}

// Paged Library and Sources views retain a logical pager target rather than
// jumping to the first unrelated page action after every D-pad activation.
{
  const focused = [];
  const nodes = {
    preferred: { disabled: false, focus() { focused.push('preferred'); } },
    other: { disabled: false, focus() { focused.push('other'); } },
    content: { disabled: false, focus() { focused.push('content'); } }
  };
  const context = {
    page: {
      querySelector(selector) {
        if (selector === '[data-library-page="next"]') return nodes.preferred;
        if (selector === '[data-library-page="previous"]') return nodes.other;
        if (selector === '[data-detail]:not([disabled])') return nodes.content;
        return null;
      }
    },
    focusFirst() { focused.push('first'); }
  };
  vm.createContext(context);
  vm.runInContext(`${functionSource('focusPagedResult')}\nthis.restore=focusPagedResult;`, context);
  assert.equal(context.restore('library', 'next'), true);
  assert.deepEqual(focused, ['preferred']);
  focused.length = 0;
  nodes.preferred.disabled = true;
  assert.equal(context.restore('library', 'next'), true);
  assert.deepEqual(focused, ['other'], 'a disabled page boundary chooses the remaining pager action');
  focused.length = 0;
  nodes.other.disabled = true;
  assert.equal(context.restore('library', 'next'), true);
  assert.deepEqual(focused, ['content'], 'a missing pager target falls back to the first result');
}

// Nested player menus unwind one level and restore the corresponding More
// option; top-level queue/More menus still return to the base control row.
{
  const settings = [];
  const closed = [];
  const context = {
    showPlayerSettingsMenu(value) { settings.push(value); },
    closeTrackMenu(value) { closed.push(value); },
    Array
  };
  vm.createContext(context);
  vm.runInContext(`${functionSource('returnFromPlayerMenu')}\nthis.run=returnFromPlayerMenu;`, context);
  for (const value of ['audio', 'subtitles', 'info']) context.run(value);
  for (const value of ['more', 'queue']) context.run(value);
  assert.deepEqual(settings, ['audio', 'subtitles', 'info']);
  assert.deepEqual(closed, ['more', 'queue']);
}

// Exercise the in-player queue renderer with a small DOM double. It must open
// on the first useful action, preserve the exact action across reordering, and
// move focus to a surviving neighbor after removal instead of jumping Close.
{
  let focused = '';
  const root = {
    buttons: [],
    set innerHTML(value) {
      this._html = value;
      this.buttons = [...value.matchAll(/<button class="track-option" data-player-queue="([^"]+)"([^>]*)>/g)].map(match => ({
        dataset: { playerQueue: match[1] },
        disabled: / disabled(?: |>|$)/.test(match[2]),
        onclick: null,
        focus() { focused = this.dataset.playerQueue; }
      }));
    },
    get innerHTML() { return this._html; },
    querySelectorAll() { return this.buttons; },
    querySelector(selector) {
      if (selector === '[data-player-queue]:not([disabled])') return this.buttons.find(button => !button.disabled) || null;
      return null;
    }
  };
  const clone = state => ({ current: state.current, history: state.history.slice(), items: state.items.map(item => ({ ...item })) });
  const context = {
    document: { getElementById: () => root },
    playerItem: { name: 'Now' },
    playbackQueue: { current: { queueId: 'now' }, history: [], items: [{ queueId: 'a', name: 'A' }, { queueId: 'b', name: 'B' }, { queueId: 'c', name: 'C' }] },
    escapeHtml: value => String(value),
    updatePlaybackQueue(next) { context.playbackQueue = next; },
    queueMove(state, id, delta) {
      const next = clone(state), index = next.items.findIndex(item => item.queueId === id);
      const item = next.items.splice(index, 1)[0];
      next.items.splice(index + delta, 0, item);
      return next;
    },
    queueRemove(state, id) {
      const next = clone(state);
      next.items = next.items.filter(item => item.queueId !== id);
      return next;
    },
    queueClearUpcoming(state) { const next = clone(state); next.items = []; return next; },
    queuePromote: clone,
    stopPlayback() {}, playQueuedCurrent() {}, closeTrackMenu() {},
    playerContext: null, controlsTimer: null, clearTimeout() {}, Array
  };
  vm.createContext(context);
  vm.runInContext(`${functionSource('showPlayerQueueMenu')}\nthis.show=showPlayerQueueMenu;`, context);
  context.show();
  assert.equal(focused, 'a:play', 'opening Up Next focuses its first useful action');
  root.buttons.find(button => button.dataset.playerQueue === 'a:down').onclick();
  assert.equal(focused, 'a:down', 'reordering preserves the exact queue action');
  root.buttons.find(button => button.dataset.playerQueue === 'a:remove').onclick();
  assert.equal(focused, 'c:remove', 'removal focuses a surviving neighboring row');
}

for (const contract of [
  '←/→ Seek', 'Select Play/Pause',
  "returnFromPlayerMenu(menu.dataset.menu)",
  "returnFromPlayerMenu(type)",
  "showPlayerQueueMenu(focusValue)",
  "showPlayerQueueMenu('close')",
  'aria-label="\'+(type===\'audio\'?\'Audio tracks\':\'Subtitles\')',
  "pendingSourcePageFocus=item.dataset.sourcePage",
  "if(pageFocus)focusPagedResult('source',pageFocus)",
  "focusPagedResult('library',direction)"
]) assert(app.includes(contract), `missing Cycle 6 parity contract: ${contract}`);

for (let index = 1; index <= 24; index += 1) {
  assert(report.includes(`C6TV-${String(index).padStart(2, '0')}`), `missing report row C6TV-${index}`);
}
for (const heading of ['Canonical player and focus re-audit', 'Mandatory post-fix re-audit', 'Verification']) {
  assert(report.includes(`## ${heading}`), `missing report section ${heading}`);
}

console.log('BeanHouseTV Cycle 6 Loop 1 parity contracts passed');
