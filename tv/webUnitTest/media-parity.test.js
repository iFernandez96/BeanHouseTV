'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const parity = require('../js/media-parity.js');

function bytes(value) { return new TextEncoder().encode(value); }

test('streaming SHA-256 matches standard vectors across chunk boundaries', () => {
  assert.equal(new parity.Sha256().update(bytes('')).digestHex(), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(new parity.Sha256().update(bytes('abc')).digestHex(), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  const hash = new parity.Sha256();
  ['The quick ', 'brown fox ', 'jumps over ', 'the lazy dog'].forEach(chunk => hash.update(bytes(chunk)));
  assert.equal(hash.digestHex(), 'd7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592');
});

test('transfer planning preserves optional integrity and safely falls back to internal Videos', () => {
  const digest = 'A'.repeat(64);
  assert.deepEqual(parity.transferPlan({ destination: 'usb-drive', sha256: digest }), {
    destinationRoot: 'videos', destinationKind: 'internal', requestedDestination: 'usb-drive',
    destinationFallback: true, expectedSha256: digest.toLowerCase(), verification: 'sha256'
  });
  assert.equal(parity.transferPlan({}).verification, 'size');
  assert.equal(parity.normalizeSha256('not-a-digest'), '');
});

test('adjacent subtitle discovery accepts sidecars, language tags, and forced variants only', () => {
  const result = parity.adjacentSubtitles('Movie Night.mkv', [
    'unrelated.srt', 'Movie Night.en.srt', 'Movie Night.vtt', 'Movie Night.en.forced.srt',
    'Movie Night.txt', 'Movie Night Commentary.srt'
  ]);
  assert.deepEqual(result.map(item => item.name), ['Movie Night.vtt', 'Movie Night.en.srt', 'Movie Night.en.forced.srt']);
  assert.equal(result[1].label, 'EN · SRT');
  assert.equal(result[2].forced, true);
});

test('content-validated SRT metadata accepts a standalone filename', () => {
  assert.equal(parity.validatedSrtLabel('The Handmaiden.mp4', '2_Eng.srt').language, 'eng');
  assert.equal(parity.validatedSrtLabel('The Handmaiden.mp4', '2_Eng.srt').validatedByContent, true);
  assert.equal(parity.validatedSrtLabel('The Handmaiden.mp4', 'captions.vtt'), null);
});

test('playback failure recovery plan offers prepare, and re-prepares an already-prepared failure (C1)', () => {
  // Never-prepared remote source the TV cannot decode: offer a first prepare and focus it (not Retry).
  assert.deepEqual(parity.playbackRecoveryPlan({ remoteUrl: 'http://x/y', sourceId: 's', sourcePath: 'a.mkv' }, 'codec'), {
    remote: true, prepare: 'first', prepareLabel: 'Prepare for TV', prepareRetry: false, focus: 'prepare'
  });
  // Already-prepared copy that will not decode: it needs converting again, so focus "Prepare again".
  assert.deepEqual(parity.playbackRecoveryPlan({ remoteUrl: 'http://x/y', sourceId: 's', sourcePath: 'a.mkv', preparationKey: 'prep-v1:x' }, 'codec'), {
    remote: true, prepare: 'again', prepareLabel: 'Prepare again', prepareRetry: true, focus: 'prepare'
  });
  // Remote but no source/path (e.g. a direct URL): no prepare path, keep Retry focus.
  assert.deepEqual(parity.playbackRecoveryPlan({ remoteUrl: 'http://x/y' }), {
    remote: true, prepare: null, prepareLabel: null, prepareRetry: false, focus: 'retry'
  });
  // Local file: no remote recovery at all.
  assert.deepEqual(parity.playbackRecoveryPlan({ sourceId: 's', sourcePath: 'a.mkv' }), {
    remote: false, prepare: null, prepareLabel: null, prepareRetry: false, focus: 'retry'
  });
  assert.deepEqual(parity.playbackRecoveryPlan(null), {
    remote: false, prepare: null, prepareLabel: null, prepareRetry: false, focus: 'retry'
  });
});

test('failure dialog default follows the failure type: transient -> Retry, needs converting -> Prepare', () => {
  const fresh = { remoteUrl: 'http://x/y', sourceId: 's', sourcePath: 'a.mkv' };
  const prepared = { remoteUrl: 'http://x/y', sourceId: 's', sourcePath: 'a.mkv', preparationKey: 'prep-v1:x' };
  // Dropped connection, stalls, timeouts, missing source, unknown: one OK press must retry, not start a conversion.
  ['network', 'playback_stall', 'buffer_timeout', 'prepare_timeout', 'source', 'player', '', undefined].forEach(reason => {
    assert.equal(parity.playbackRecoveryPlan(fresh, reason).focus, 'retry', 'fresh ' + reason);
    assert.equal(parity.playbackRecoveryPlan(prepared, reason).focus, 'retry', 'prepared ' + reason);
    // Prepare stays on offer either way; only the default changes.
    assert.equal(parity.playbackRecoveryPlan(fresh, reason).prepare, 'first');
    assert.equal(parity.playbackRecoveryPlan(prepared, reason).prepareLabel, 'Prepare again');
  });
  // The TV cannot decode the file: converting (again) is the fix.
  assert.equal(parity.playbackRecoveryPlan(fresh, 'codec').focus, 'prepare');
  assert.equal(parity.playbackRecoveryPlan(prepared, 'codec').focus, 'prepare');
  // The player rejected the file while opening it: convert a never-prepared file,
  // but a copy already made for this TV points at the link, so Retry.
  assert.equal(parity.playbackRecoveryPlan(fresh, 'prepare').focus, 'prepare');
  assert.equal(parity.playbackRecoveryPlan(prepared, 'prepare').focus, 'retry');
  // No prepare path: always Retry.
  assert.equal(parity.playbackRecoveryPlan({ remoteUrl: 'http://x/y' }, 'codec').focus, 'retry');
});
