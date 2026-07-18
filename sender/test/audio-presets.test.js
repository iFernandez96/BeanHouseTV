'use strict';

const assert = require('assert');
const { AUDIO_PRESETS, normalizeAudioPreset, audioFilterChain, dialogueDownmix } = require('../audio-presets');

assert.deepStrictEqual(AUDIO_PRESETS, ['dialogue', 'night', 'normalize']);

// Absent / empty / 'off' all mean "no preset"; casing is tolerated; anything
// else is a 400-class client error, never a silent fallback.
assert.strictEqual(normalizeAudioPreset(undefined), null);
assert.strictEqual(normalizeAudioPreset(null), null);
assert.strictEqual(normalizeAudioPreset(''), null);
assert.strictEqual(normalizeAudioPreset('off'), null);
assert.strictEqual(normalizeAudioPreset('dialogue'), 'dialogue');
assert.strictEqual(normalizeAudioPreset('Night'), 'night');
assert.strictEqual(normalizeAudioPreset('NORMALIZE'), 'normalize');
for (const bad of ['loud', 'dialog', 42, {}, 'dialogue,night']) {
  assert.throws(() => normalizeAudioPreset(bad), error => error.code === 'INVALID_AUDIO_PRESET' && error.httpStatus === 400 && error.retryable === false);
}

// normalize: one-pass loudnorm only, no dynamics, no downmix.
assert.strictEqual(audioFilterChain('normalize', { channels: 6, channelLayout: '5.1' }), 'loudnorm=I=-16:LRA=11:TP=-1.5');
assert.strictEqual(audioFilterChain('normalize', { channels: 2, channelLayout: 'stereo' }), 'loudnorm=I=-16:LRA=11:TP=-1.5');

// night: hard 4:1 leveling with makeup gain, then the quieter loudness target.
assert.strictEqual(
  audioFilterChain('night', { channels: 6, channelLayout: '5.1' }),
  'acompressor=ratio=4:threshold=-24dB:attack=15:release=200:makeup=6dB,loudnorm=I=-18:LRA=7:TP=-2.0'
);

// dialogue on stereo sources: no pan stage, just gentle compression + loudnorm.
assert.strictEqual(
  audioFilterChain('dialogue', { channels: 2, channelLayout: 'stereo' }),
  'acompressor=ratio=2:threshold=-18dB:attack=20:release=250:makeup=2dB,loudnorm=I=-16:LRA=11:TP=-1.5'
);

// dialogue on 5.1: center-forward pan downmix leads the chain and the center
// channel sits above the fronts (0.5 vs 0.35).
assert.strictEqual(
  audioFilterChain('dialogue', { channels: 6, channelLayout: '5.1' }),
  'pan=stereo|FL=0.5*FC+0.35*FL+0.25*BL+0.15*LFE|FR=0.5*FC+0.35*FR+0.25*BR+0.15*LFE,'
  + 'acompressor=ratio=2:threshold=-18dB:attack=20:release=250:makeup=2dB,loudnorm=I=-16:LRA=11:TP=-1.5'
);

// pan may only reference channels present in the source layout.
assert.strictEqual(dialogueDownmix({ channels: 6, channelLayout: '5.1(side)' }), 'pan=stereo|FL=0.5*FC+0.35*FL+0.25*SL+0.15*LFE|FR=0.5*FC+0.35*FR+0.25*SR+0.15*LFE');
assert.strictEqual(dialogueDownmix({ channels: 8, channelLayout: '7.1' }), 'pan=stereo|FL=0.5*FC+0.35*FL+0.25*BL+0.25*SL+0.15*LFE|FR=0.5*FC+0.35*FR+0.25*BR+0.25*SR+0.15*LFE');
assert.strictEqual(dialogueDownmix({ channels: 6, channelLayout: '6.1' }).includes('0.2*BC'), true, 'back-center folds into both sides');
assert.strictEqual(dialogueDownmix({ channels: 4, channelLayout: 'quad' }), 'pan=stereo|FL=0.35*FL+0.25*BL|FR=0.35*FR+0.25*BR', 'layouts without FC/LFE only mix what exists');

// Missing layout metadata: known counts assume the standard layout, anything
// else skips pan (encoder -ac 2 downmix still applies downstream).
assert.strictEqual(dialogueDownmix({ channels: 6, channelLayout: null }), dialogueDownmix({ channels: 6, channelLayout: '5.1' }));
assert.strictEqual(dialogueDownmix({ channels: 8, channelLayout: 'unknown-layout' }), dialogueDownmix({ channels: 8, channelLayout: '7.1' }));
assert.strictEqual(dialogueDownmix({ channels: 5, channelLayout: 'weird' }), null);
assert.strictEqual(dialogueDownmix({ channels: 2, channelLayout: 'stereo' }), null);
assert.strictEqual(dialogueDownmix(null), null);
assert.ok(!audioFilterChain('dialogue', { channels: 5, channelLayout: 'weird' }).includes('pan='), 'unknown layouts never emit a pan stage');

assert.throws(() => audioFilterChain('loud', {}), error => error.code === 'INVALID_AUDIO_PRESET');

console.log('Audio preset filter-chain mapping tests passed');
