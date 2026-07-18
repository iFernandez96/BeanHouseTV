'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const rails = require('../js/home-rails.js');

test('clearing one Home rail persists an independent bounded snapshot cutoff', () => {
  const now = 50_000;
  const first = rails.clear({}, 'continueWatching', now, now);
  assert.deepEqual(first, { continueWatching: now, recent: 0 });
  const second = rails.clear(first, 'recent', now + 100, now + 100);
  assert.deepEqual(second, { continueWatching: now, recent: now + 100 });
  assert.deepEqual(rails.normalizeState(second, now + 200), second, 'valid state survives an app restart');
});

test('a clear hides only the old snapshot and later activity reappears', () => {
  const cutoff = 20_000;
  assert.equal(rails.visibleAt(19_999, cutoff), false);
  assert.equal(rails.visibleAt(cutoff, cutoff), false);
  assert.equal(rails.visibleAt(cutoff + 1, cutoff), true, 'playing or adding after clear reappears');
  assert.equal(rails.visibleAt(0, 0), true, 'pre-clear untimestamped library items keep legacy visibility');
});

test('the cutoff model never mutates media or resume progress', () => {
  const media = { name: 'Coco.mp4', position: 123_000, duration: 600_000, favorite: true, watched: false, lastPlayed: 1000 };
  const before = structuredClone(media);
  const state = rails.clear({}, 'continueWatching', 2000, 2000);
  assert.equal(rails.visibleAt(media.lastPlayed, state.continueWatching), false);
  assert.deepEqual(media, before, 'clear changes presentation state only');
  media.lastPlayed = 2001;
  assert.equal(rails.visibleAt(media.lastPlayed, state.continueWatching), true);
  assert.equal(media.position, 123_000, 'resume progress remains intact when the title reappears');
});

test('malformed, negative, and implausibly future persisted cutoffs fail open', () => {
  const now = 1_000_000;
  assert.deepEqual(rails.normalizeState({ continueWatching: 'bad', recent: -1 }, now), { continueWatching: 0, recent: 0 });
  assert.equal(rails.normalizeState({ recent: now + 86_400_001 }, now).recent, 0);
  assert.equal(rails.clear({ recent: 20 }, 'unknown', 30, now).recent, 20);
});

