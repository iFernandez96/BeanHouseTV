'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const parity = require('../js/product-parity.js');

test('remote recents are durable, deduplicated, newest-first, and bounded', () => {
  let items = [];
  items = parity.rememberRemoteRecent(items, {
    queueMediaKey: 'remote:desktop:Movies/A.mkv', name: 'A.mkv', size: 100,
    sourceId: 'desktop', sourcePath: 'Movies/A.mkv', remoteUrl: 'http://desktop/a',
    thumbnail: 'http://desktop/a.jpg'
  }, { position: 12_000, duration: 60_000, lastPlayed: 10 }, 100, 2);
  items = parity.rememberRemoteRecent(items, {
    queueMediaKey: 'remote:phone:B.mp4', name: 'B.mp4', sourceId: 'phone',
    sourcePath: 'B.mp4', remoteUrl: 'http://phone/b'
  }, { lastPlayed: 20 }, 200, 2);
  items = parity.rememberRemoteRecent(items, {
    queueMediaKey: 'remote:desktop:Movies/A.mkv', name: 'A renamed.mkv', sourceId: 'desktop',
    sourcePath: 'Movies/A.mkv', remoteUrl: 'http://desktop/a'
  }, { position: 24_000, lastPlayed: 30 }, 300, 2);
  assert.equal(items.length, 2);
  assert.equal(items[0].mediaKey, 'remote:desktop:Movies/A.mkv');
  assert.equal(items[0].name, 'A renamed.mkv');
  assert.equal(items[0].position, 24_000);
  assert.equal(items[0].thumbnail, 'http://desktop/a.jpg', 'an update without artwork must retain known remote artwork');

  items = parity.rememberRemoteRecent(items, {
    queueMediaKey: 'remote:desktop:C.mp4', name: 'C.mp4', sourceId: 'desktop',
    sourcePath: 'C.mp4', remoteUrl: 'http://desktop/c'
  }, { lastPlayed: 40 }, 400, 2);
  assert.deepEqual(items.map(item => item.mediaKey), ['remote:desktop:C.mp4', 'remote:desktop:Movies/A.mkv']);
});

test('storage selection reports exact reclaim bytes and selected identities', () => {
  const result = parity.summarizeSelection([
    { path: 'videos/A.mp4', size: 100 },
    { path: 'removable/B.mkv', size: 250 },
    { path: 'videos/C.mp4', size: 500 }
  ], { 'videos/A.mp4': true, 'removable/B.mkv': true });
  assert.equal(result.count, 2);
  assert.equal(result.bytes, 350);
  assert.deepEqual(result.items.map(item => item.path), ['videos/A.mp4', 'removable/B.mkv']);
});

test('network assessment compares measured throughput to title bitrate', () => {
  assert.equal(parity.networkAssessment({ mbps: 40 }, 10_000_000).label, 'Excellent');
  assert.equal(parity.networkAssessment({ mbps: 12 }, 10_000_000).label, 'Marginal');
  assert.equal(parity.networkAssessment({ mbps: 8 }, 10_000_000).label, 'Too slow');
  assert.match(parity.networkAssessment({ mbps: 8 }, 10_000_000).detail, /prepare/i);
  assert.equal(parity.networkAssessment({ mbps: 35 }, 0).label, 'Good');
});
