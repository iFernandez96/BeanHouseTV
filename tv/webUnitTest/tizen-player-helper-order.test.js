'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const revealDefinition = source.indexOf('function revealPlayerControlsPreservingSelection(');
const seekDefinition = source.indexOf('function seekBy(');
const settingsDefinition = source.indexOf('function showPlayerSettingsMenu(');
const settingsCallSite = source.indexOf("if(action==='more')showPlayerSettingsMenu()");
const bundleClose = source.lastIndexOf('})();');

function definition(name) {
  const matches = [...source.matchAll(new RegExp('  function ' + name + '\\([^\\n]+', 'g'))];
  assert(matches.length === 1, `${name} must have one canonical in-bundle definition.`);
  return matches[0][0];
}

assert(revealDefinition >= 0, 'The focus-preserving player-controls helper must exist.');
assert(revealDefinition < seekDefinition, 'Legacy Tizen must see the controls helper before seek handlers call it.');
assert(settingsDefinition >= 0, 'The consolidated player-settings helper must exist.');
assert(settingsDefinition < settingsCallSite, 'Legacy Tizen must see the settings helper before player actions call it.');
assert(revealDefinition < bundleClose, 'The controls helper must stay inside the application IIFE.');
assert(settingsDefinition < bundleClose, 'The settings helper must stay inside the application IIFE.');
assert(!source.includes('playerMarkup=function'), 'Player markup must not depend on a late runtime override.');
definition('playerMarkup');
assert(definition('showPlayerControls').includes('preferred&&!preserve'), 'All player-control reveals must use preferred focus only as a fallback.');

// Execute the exact shipped helper and seek handler together. The former
// regression could pass a textual call-site check while the helper itself was
// outside the initialized Tizen bundle, producing ReferenceError only when a
// physical seek key reached seekBy.
{
  let focused = 0;
  const selected = {
    dataset: { player: 'queue' },
    focus() { focused += 1; context.document.activeElement = selected; }
  };
  let pendingCommit = null;
  const context = {
    playing: true, playbackId: 'player-test',
    scrubTarget: null, scrubWasPlaying: false, scrubKind: null, seekTimer: null,
    document: {
      activeElement: selected,
      body: { contains: value => value === selected }
    },
    modalRoot: { contains: value => value === selected },
    webapis: { avplay: {
      getCurrentTime: () => 30000,
      getDuration: () => 120000,
      getState: () => 'PAUSED',
      pause() {}, play() {},
      seekTo: (target, success) => success()
    } },
    hotPathLogsEnabled: false, playbackLog() {}, playbackWarn() {}, playbackPosition: () => 40000, clearSubtitleCue() {},
    updatePlayerUi() {}, showPlayerControls() {}, resetControlsTimer() {}, focusPlayer() {
      throw new Error('selected control was replaced by fallback focus');
    },
    playerActions: () => [selected],
    playerZone: 'actions', playerActionIndex: 0,
    playbackControllable: () => true, notePlaybackNotControllable() {},
    clampSeekTargetMs: (target, duration) => Math.max(0, duration > 0 ? Math.min(target, duration - 1000) : target),
    clearTimeout() {}, setTimeout: fn => { pendingCommit = fn; return 1; },
    Math, Error
  };
  vm.createContext(context);
  // seekBy now delegates to the debounced previewSeek/commitSeek accumulator (HK3),
  // so all three shipped helpers must run together through the real code path.
  vm.runInContext(`${definition('revealPlayerControlsPreservingSelection')}\n${definition('previewSeek')}\n${definition('commitSeek')}\n${definition('seekBy')}\nthis.run=seekBy;`, context);
  context.run(10000);
  assert(focused === 1, 'A legacy-bundle seek must preserve the selected player action.');
  assert(context.document.activeElement === selected, 'A legacy-bundle seek must retain focus identity.');
  if (pendingCommit) pendingCommit();
}

console.log('Tizen player helper ordering and runtime checks passed: 12 assertions');
