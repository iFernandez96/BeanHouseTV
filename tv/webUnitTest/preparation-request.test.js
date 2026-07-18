'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const requests = require('../js/preparation-request.js');

const base = {
  sourceId: 'phone-1', path: 'movie.mkv', inputUrl: 'http://198.51.100.20:8790/media/abc',
  name: 'movie.mkv', size: 123456, modified: 1000, preparationKey: 'prep-v1-mobile-test',
  intent: 'play', client: 'beanhouse-tv'
};

test('an online phone source is prepared by reachable URL rather than desktop source/path', () => {
  const result = requests.build({ ...base, source: { id: 'phone-1', type: 'phone', online: true, available: true } });
  assert.equal(result.ok, true);
  assert.equal(result.kind, 'url');
  assert.equal(result.body.inputUrl, base.inputUrl);
  assert.equal(result.body.name, 'movie.mkv');
  assert.equal(result.body.size, 123456);
  assert.equal(result.body.source, undefined);
  assert.equal(result.body.path, undefined);
});

test('a desktop catalog source retains source/path preparation', () => {
  const result = requests.build({ ...base, source: { id: 'src-1', type: 'computer', online: true, available: true }, sourceId: 'src-1' });
  assert.equal(result.ok, true);
  assert.equal(result.kind, 'catalog');
  assert.equal(result.body.source, 'src-1');
  assert.equal(result.body.path, 'movie.mkv');
  assert.equal(result.body.inputUrl, undefined);
});

test('mobile preflight failures are actionable and do not emit a request body', () => {
  const offline = requests.build({ ...base, source: { type: 'phone', online: false, available: true } });
  assert.equal(offline.ok, false);
  assert.match(offline.error, /offline|Reconnect/i);
  assert.equal(offline.body, undefined);

  const noSize = requests.build({ ...base, size: 0, source: { type: 'phone', online: true, available: true } });
  assert.equal(noSize.ok, false);
  assert.match(noSize.error, /file size|catalog/i);

  const noUrl = requests.build({ ...base, inputUrl: '', source: { type: 'phone', online: true, available: true } });
  assert.equal(noUrl.ok, false);
  assert.match(noUrl.error, /reachable video address|Refresh Sources/i);
});

test('URL requests preserve retry and optional verified integrity metadata', () => {
  const hash = 'a'.repeat(64);
  const result = requests.build({ ...base, source: { type: 'phone', online: true, available: true }, retry: true, sha256: hash, hashUrl: 'http://198.51.100.20:8790/hash/abc' });
  assert.equal(result.body.retry, true);
  assert.equal(result.body.sha256, hash);
  assert.equal(result.body.hashUrl, 'http://198.51.100.20:8790/hash/abc');
});

