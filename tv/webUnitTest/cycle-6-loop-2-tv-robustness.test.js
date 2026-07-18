'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const report = fs.readFileSync(require.resolve('../docs/cycle-6-loop-2-tv-robustness.md'), 'utf8');

function functionSource(name) {
  const match = app.match(new RegExp('  function ' + name + '\\([^\\n]+'));
  assert(match, `missing ${name}`);
  return match[0];
}

// Native Tizen callback APIs are not Promise based and may fail to invoke
// either callback. The shared guard must settle exactly once on timeout and
// reject every success/failure callback that arrives afterward.
{
  let success, failure, timer, cleared = 0;
  const results = [];
  const context = {
    nativeCallbackCancels: [],
    setTimeout(callback, delay) { timer = { callback, delay }; return 17; },
    clearTimeout(id) { if (id === 17) cleared += 1; },
    Error, Number, Math
  };
  vm.createContext(context);
  vm.runInContext(`${functionSource('boundedNativeCallback')}\nthis.run=boundedNativeCallback;`, context);
  const cancel = context.run(
    (resolve, reject) => { success = resolve; failure = reject; },
    value => results.push(['success', value]),
    error => results.push(['error', error]),
    'Storage inventory', 25
  );
  assert.equal(timer.delay, 25);
  timer.callback();
  assert.equal(results.length, 1);
  assert.equal(results[0][0], 'error');
  assert.equal(results[0][1].code, 'NATIVE_CALLBACK_TIMEOUT');
  success('late success');
  failure(new Error('late failure'));
  assert.equal(results.length, 1, 'late callbacks cannot replace timeout settlement');
  assert.equal(cancel(), false, 'an already settled native call cannot be canceled again');
  assert(cleared >= 1);
}

// Success and synchronous failure use the same exactly-once settlement path.
{
  let timer, clears = 0;
  const results = [];
  const context = {
    nativeCallbackCancels: [],
    setTimeout(callback) { timer = callback; return 9; },
    clearTimeout(id) { if (id === 9) clears += 1; },
    Error, Number, Math
  };
  vm.createContext(context);
  vm.runInContext(`${functionSource('boundedNativeCallback')}\nthis.run=boundedNativeCallback;`, context);
  context.run(resolve => resolve('ready'), value => results.push(value), error => results.push(error), 'Storage', 10);
  assert.equal(timer, undefined, 'a synchronously settled call does not leave a watchdog behind');
  assert.deepEqual(results, ['ready']);
  assert.equal(clears, 0);
  context.run(() => { throw new Error('sync failure'); }, value => results.push(value), error => results.push(error.message), 'Storage', 10);
  assert.deepEqual(results, ['ready', 'sync failure']);
  context.run(resolve => resolve('bad payload'), () => { throw new Error('success handler failed'); }, error => results.push(error.message), 'Storage', 10);
  assert.deepEqual(results, ['ready', 'sync failure', 'success handler failed']);
}

// Relative seeks (on-screen ±10s buttons, phone app-control) route through the
// debounced previewSeek/commitSeek accumulator so no undebounced native seekTo is
// issued per press; the attempt-fenced native callback path is exercised on
// commitSeek below (relative seeks now commit through it). HK3.
{
  let previews = 0, lastDelta = null;
  const context = {
    playing: true,
    previewSeek(delta) { previews += 1; lastDelta = delta; }
  };
  vm.createContext(context);
  vm.runInContext(`${functionSource('seekBy')}\nthis.seek=seekBy;`, context);
  context.seek(10000);
  assert.equal(previews, 1, 'relative seek delegates to the debounced previewSeek path');
  assert.equal(lastDelta, 10000, 'relative seek forwards the delta unchanged');
}

// Timeline seek is the highest-risk path because completion can resume play.
// Replacing or stopping playback must suppress both success and failure effects.
{
  let success, failure, plays = 0, updates = 0, timers = 0;
  const logs = [];
  const context = {
    playing: true, playbackId: 'old', playbackStage: 'paused',
    scrubTarget: 45000, scrubWasPlaying: true, scrubKind: 'timeline',
    webapis: { avplay: {
      seekTo(target, onSuccess, onFailure) { success = onSuccess; failure = onFailure; },
      play() { plays += 1; }
    } },
    playbackPosition: () => 30000, hotPathLogsEnabled: false, playbackLog(...args) { logs.push(args); }, playbackWarn() {}, clearSubtitleCue() {},
    updatePlayerUi() { updates += 1; }, resetControlsTimer() { timers += 1; }, Error
  };
  vm.createContext(context);
  vm.runInContext(`${functionSource('commitSeek')}\nthis.commit=commitSeek;`, context);
  context.commit();
  const initiatedLogs = logs.length;
  context.playbackId = 'replacement';
  success(); failure(new Error('late'));
  assert.deepEqual({ plays, updates, timers, logs: logs.length }, { plays: 0, updates: 0, timers: 0, logs: initiatedLogs });
  context.playbackId = 'old';
  success();
  assert.deepEqual({ plays, updates, timers }, { plays: 1, updates: 1, timers: 1 });
}

// Previous/restart uses the same AVPlay callback shape and must carry the same
// attempt ownership as relative and timeline seeking.
{
  let success, failure, updates = 0;
  const logs = [];
  const context = {
    playing: true, playbackId: 'old',
    webapis: { avplay: { seekTo(target, onSuccess, onFailure) { success = onSuccess; failure = onFailure; } } },
    hotPathLogsEnabled: false, playbackLog(...args) { logs.push(args); }, playbackWarn() {}, updatePlayerUi() { updates += 1; }, Error
  };
  vm.createContext(context);
  vm.runInContext(`${functionSource('restartCurrentPlayback')}\nthis.restart=restartCurrentPlayback;`, context);
  context.restart();
  context.playbackId = 'replacement';
  success(); failure(new Error('late'));
  assert.equal(updates, 0);
  assert.equal(logs.length, 0);
  context.playbackId = 'old';
  success();
  assert.equal(updates, 1);
}

// commitSeek now owns the native seekTo for relative seeks too (seekBy delegates
// to previewSeek -> commitSeek), so attempt fencing is asserted on it, not seekBy.
for (const name of ['commitSeek', 'restartCurrentPlayback']) {
  const source = functionSource(name);
  assert(source.includes('playbackId'), `${name} must capture attempt ownership`);
  assert(source.includes('!playing||playbackId!==attempt'), `${name} callbacks must reject stale playback`);
}

for (const name of ['readStorage', 'checkTransferPreflight', 'startSystemDownload', 'beginLegacyFile', 'beginFile']) {
  assert(functionSource(name).includes('getStorageInfo('), `${name} must bound the native storage-capacity callback`);
}
assert.equal((app.match(/getStorageInfo\(/g) || []).length, 6, 'all five storage-capacity consumers use the shared guard');
assert.equal((app.match(/getStorageList\(/g) || []).length, 4, 'all three storage-list consumers use the shared guard');
assert(app.includes('getStorageList(function(items)'), 'storage inventory must bound removable-storage enumeration');
assert.equal((app.match(/getStorageList\(function\(storages\)/g) || []).length, 2, 'both library scan entry points bound storage enumeration');
for (const [nativeCall, expected] of [
  ['tizen.filesystem.resolve(', 1], ['tizen.filesystem.deleteFile(', 1],
  ['tizen.filesystem.rename(', 1], ['tizen.filesystem.listStorages(', 1],
  ["tizen.systeminfo.getPropertyValue('STORAGE'", 1],
  ['tizen.content.scanFile(', 1], ['tizen.content.find(', 1],
  ['tizen.content.createThumbnail(', 1], ['directory.listFiles(', 1]
]) {
  assert.equal((app.match(new RegExp(nativeCall.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length, expected,
    `${nativeCall} must exist only behind its bounded wrapper`);
}

assert.equal((app.match(/  function playerMarkup\(/g) || []).length, 1);
const markup = functionSource('playerMarkup');
assert.equal((markup.match(/<button[^>]+data-player="/g) || []).length, 8);
for (const advanced of ['audio', 'subtitles', 'repeat', 'speed', 'display', 'info']) {
  assert(!markup.includes(`data-player="${advanced}"`));
}
for (const contract of [
  "returnFromPlayerMenu(menu.dataset.menu)",
  "showPlayerQueueMenu(focusValue)",
  "preferredId+':'",
  "neighbor?neighbor.queueId+':remove':'close'"
]) assert(app.includes(contract), `missing stressed player/queue contract: ${contract}`);

for (let index = 1; index <= 24; index += 1) {
  assert(report.includes(`C6R-${String(index).padStart(2, '0')}`), `missing report row C6R-${index}`);
}
for (const heading of ['Explicit player and queue stress', 'Mandatory post-fix re-audit', 'Verification']) {
  assert(report.includes(`## ${heading}`), `missing report section ${heading}`);
}

console.log('BeanHouseTV Cycle 6 Loop 2 robustness contracts passed');
