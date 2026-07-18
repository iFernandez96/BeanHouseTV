'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const requests = require('../js/preparation-request.js');

const source = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');

// Storage and label contracts: bounded per-item store, global default key,
// human option strings (no emojis, no raw enum values in the UI).
assert(source.includes("loadJson('beanhouse:audio-presets',{})"));
assert(source.includes("localStorage.getItem('beanhouse:audio-preset-default')"));
assert(source.includes("safeStoreText('beanhouse:audio-preset-default',next)"), 'the global default must go through the guarded scalar store');
assert(source.includes("{off:'Off',dialogue:'Dialogue Boost',night:'Night Mode',normalize:'Normalize Volume'}"));

// Request contract: every prepare request derives its preset from the
// per-item store (falling back to the global default) and the field is
// injected into the shared request builder.
assert(source.includes('audioPreset:audioPresetFor(item)'), 'preparationRequestFor must include the effective preset');
assert(source.includes('audioPreset:normalizeAudioPreset(body.audioPreset)'), 'local preparation state must remember the requested preset');

// Player-menu wiring: an entry next to Subtitles, a dedicated options menu,
// and a re-prepare path that resumes from the current position.
const settingsMenu = source.slice(source.indexOf('function showPlayerSettingsMenu('), source.indexOf('function bindPlayerActions('));
assert(settingsMenu.indexOf('data-player-setting="subtitles"') < settingsMenu.indexOf('data-player-setting="audio-preset"'), 'the Audio Boost entry sits next to Subtitles');
assert(source.includes("if(action==='audio-preset')openAudioPresetMenu();"));
assert(source.includes('function openAudioPresetMenu()'));
const reprepare = source.slice(source.indexOf('function requestAudioPresetReprepare('), source.indexOf('function cyclePlaybackSpeed('));
assert(reprepare.indexOf('playbackPosition()') >= 0 && reprepare.indexOf('playbackPosition()') < reprepare.indexOf('stopPlayback(false)'), 'the resume position must be captured before playback stops');
assert(reprepare.includes("startPreparation({path:path,size:size,modified:modified},item,'play',false)"), 'preset switches reuse the existing preparation flow');
assert(reprepare.includes('preparation.resumePosition=position'));
assert(source.includes('position:Number(preparation&&preparation.resumePosition)||0'), 'the prepared handoff resumes from the captured position');

// Details screen and Settings wiring.
assert(source.includes('data-media="audio-preset"'));
assert(source.includes('persistAudioPreset(item,nextAudioPreset(audioPresetFor(item)))'));
assert(source.includes('data-setting-audio-preset'));

// Behavior of the persistence helpers, executed from the real source.
function createPresetHarness(options) {
  options = options || {};
  const stored = new Map(Object.entries(options.storage || {}));
  const logs = [];
  const context = {
    AUDIO_PRESET_VALUES: ['off', 'dialogue', 'night', 'normalize'],
    AUDIO_PRESET_LABELS: { off: 'Off', dialogue: 'Dialogue Boost', night: 'Night Mode', normalize: 'Normalize Volume' },
    audioPresets: JSON.parse(JSON.stringify(options.presets || {})),
    localStorage: { getItem: key => (stored.has(key) ? stored.get(key) : null), setItem: (key, value) => stored.set(key, String(value)) },
    safeStoreJson(key, value) { stored.set(key, JSON.stringify(value)); return true; },
    remoteMediaKey(sourceId, sourcePath) { return 'remote:' + String(sourceId || 'unknown') + ':' + String(sourcePath || 'unknown'); },
    mediaIdentity(item) { return item && (item.queueMediaKey || item.identity) || ''; },
    logEvent(level, component, event, detail) { logs.push({ level, component, event, detail }); },
    // Monotonic clock: real Date.now() ties within a millisecond would make
    // LRU eviction order nondeterministic.
    Date: { now: (() => { let tick = 0; return () => ++tick; })() }
  };
  const start = source.indexOf('  function normalizeAudioPreset(value)');
  const end = source.indexOf('  function preparationKeyFor(', start);
  assert(start >= 0 && end > start, 'expected the audio preset helper block');
  vm.runInNewContext(source.slice(start, end) + '\nthis.hooks={normalizeAudioPreset:normalizeAudioPreset,audioPresetLabel:audioPresetLabel,nextAudioPreset:nextAudioPreset,audioPresetDefault:audioPresetDefault,audioPresetIdentity:audioPresetIdentity,audioPresetFor:audioPresetFor,persistAudioPreset:persistAudioPreset,state:function(){return audioPresets;}};', context);
  return { hooks: context.hooks, stored, logs };
}

{
  const { hooks } = createPresetHarness();
  assert.equal(hooks.normalizeAudioPreset('DIALOGUE'), 'dialogue');
  assert.equal(hooks.normalizeAudioPreset('loudest'), 'off', 'unknown values degrade to off, never to a request field');
  assert.equal(hooks.audioPresetLabel('night'), 'Night Mode');
  assert.equal(hooks.nextAudioPreset('normalize'), 'off', 'cycling wraps around');
}

// Global default applies only when the item has no per-item choice; a
// per-item 'off' explicitly overrides a non-off default.
{
  const { hooks } = createPresetHarness({
    storage: { 'beanhouse:audio-preset-default': 'night' },
    presets: { 'remote:src-1:movie.mkv': { preset: 'off', updatedAt: 1 } }
  });
  assert.equal(hooks.audioPresetFor({ sourceId: 'src-1', sourcePath: 'movie.mkv' }), 'off');
  assert.equal(hooks.audioPresetFor({ sourceId: 'src-1', sourcePath: 'other.mkv' }), 'night');
}

// Prepared items resolve to their ORIGINAL source identity so a choice made
// during prepared playback governs future prepares of the same video.
{
  const { hooks } = createPresetHarness();
  const preparedItem = { queueMediaKey: 'prepared:prep-v1-abc', sourceId: 'prepared', preparationSource: 'src-1', preparationPath: 'movie.mkv' };
  assert.equal(hooks.audioPresetIdentity(preparedItem), 'remote:src-1:movie.mkv');
  hooks.persistAudioPreset(preparedItem, 'dialogue');
  assert.equal(hooks.audioPresetFor({ sourceId: 'src-1', sourcePath: 'movie.mkv' }), 'dialogue');
}

// The store is a bounded LRU (~200 entries): the oldest entries are evicted
// and the persisted JSON matches the in-memory map.
{
  const { hooks, stored } = createPresetHarness();
  for (let index = 0; index < 205; index += 1) hooks.persistAudioPreset({ identity: 'local:media-' + index }, 'dialogue');
  const state = JSON.parse(stored.get('beanhouse:audio-presets'));
  const keys = Object.keys(state);
  assert(keys.length <= 200, 'the preset store must stay bounded');
  assert(!keys.includes('local:media-0'), 'the least recently used entry is evicted first');
  assert(keys.includes('local:media-204'));
}

// Request-builder contract: valid presets ride on the prepare body; 'off'
// and junk are omitted so the sender keeps the historical cache identity.
const base = {
  sourceId: 'src-1', path: 'movie.mkv', name: 'movie.mkv', size: 123456, modified: 1000,
  preparationKey: 'prep-v1-audio-test', intent: 'play', client: 'beanhouse-tv',
  source: { id: 'src-1', type: 'computer', online: true, available: true }
};
assert.equal(requests.build({ ...base, audioPreset: 'dialogue' }).body.audioPreset, 'dialogue');
assert.equal(requests.build({ ...base, audioPreset: 'Night' }).body.audioPreset, 'night');
assert.equal(requests.build({ ...base, audioPreset: 'off' }).body.audioPreset, undefined);
assert.equal(requests.build({ ...base }).body.audioPreset, undefined);
assert.equal(requests.build({ ...base, audioPreset: 'loudest' }).body.audioPreset, undefined);

console.log('BeanHouseTV audio preset persistence, request and menu contracts passed');
