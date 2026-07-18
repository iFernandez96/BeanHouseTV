'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const cacheModule = require('../js/subtitle-cache.js');

function srt(text) {
  return `1\n00:00:01,000 --> 00:00:02,000\n${text || 'Hello'}\n`;
}

function harness(options = {}) {
  const files = options.files || new Map();
  const stored = options.stored || new Map();
  const downloads = [];
  const removed = [];
  const responses = options.responses || {};
  let time = options.time || 1000;
  const adapter = {
    async download(url, root, name) {
      downloads.push(url);
      const response = responses[url];
      if (response instanceof Error) throw response;
      if (response && response.deferred) {
        await response.deferred.promise;
      }
      const path = `${root}/${name}`;
      const sample = response && response.sample !== undefined ? response.sample : srt(url);
      files.set(path, { sample, size: response && response.size || Buffer.byteLength(sample) });
      return { path, contentType: response && response.contentType };
    },
    async inspect(path) {
      if (!files.has(path)) throw new Error('missing cache file');
      return files.get(path);
    },
    async remove(path) {
      removed.push(path);
      files.delete(path);
    },
    async localUri(path) {
      if (!files.has(path)) throw new Error('missing cache file');
      return `file://${path}`;
    }
  };
  const store = {
    getItem(key) { return stored.has(key) ? stored.get(key) : null; },
    setItem(key, value) { stored.set(key, String(value)); }
  };
  const cache = cacheModule.create({
    adapter, store, now: () => time,
    maxFileBytes: options.maxFileBytes || 1024,
    maxBytes: options.maxBytes || 4096,
    maxCount: options.maxCount || 8,
    ttlMs: options.ttlMs || 1000,
    cacheRoot: 'wgt-private/beanhouse-subtitles'
  });
  return { cache, adapter, store, stored, files, downloads, removed, setTime(value) { time = value; }, tick(value = 1) { time += value; } };
}

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test('remote subtitle download validates and returns a local AVPlay URI', async () => {
  const url = 'http://phone/subtitles/Movie.en.srt';
  const h = harness({ responses: { [url]: { sample: srt('Success'), contentType: 'application/x-subrip' } } });
  const result = await h.cache.prepare({ name: 'Movie.en.srt', url, remote: true });
  assert.equal(result.cacheHit, false);
  assert.match(result.uri, /^file:\/\/wgt-private\/beanhouse-subtitles\/subtitle-/);
  assert.equal(h.downloads.length, 1);
  assert.equal(h.cache.snapshot().entries[result.id].url, url);
});

test('cache hits and concurrent requests deduplicate by stable URL identity', async () => {
  const url = 'https://desktop/media/Movie.vtt?token=abc';
  const gate = deferred();
  const h = harness({ responses: { [url]: { sample: 'WEBVTT\n\n00:01.000 --> 00:02.000\nHello', deferred: gate } } });
  const first = h.cache.prepare({ name: 'Movie.vtt', url, remote: true });
  const duplicate = h.cache.prepare({ name: 'Different label.vtt', url, remote: true });
  assert.strictEqual(first, duplicate, 'in-flight requests share one promise');
  gate.resolve();
  const downloaded = await first;
  assert.equal(downloaded.cacheHit, false);
  assert.equal(h.downloads.length, 1);
  const hit = await h.cache.prepare({ name: 'Movie.vtt', url, remote: true });
  assert.equal(hit.cacheHit, true);
  assert.equal(hit.path, downloaded.path);
  assert.equal(h.downloads.length, 1);
});

test('invalid extension, response type, size, and content fail closed and remove files', async () => {
  const htmlUrl = 'http://phone/Movie.srt';
  const html = harness({ responses: { [htmlUrl]: { sample: '<!doctype html><html>login</html>', contentType: 'text/html' } } });
  await assert.rejects(html.cache.prepare({ name: 'Movie.srt', url: htmlUrl, remote: true }), /unsupported content type|web page/i);
  assert.equal(Object.keys(html.cache.snapshot().entries).length, 0);

  const binaryUrl = 'http://phone/Binary.ass';
  const binary = harness({ responses: { [binaryUrl]: { sample: '[Script Info]\u0000binary' } } });
  await assert.rejects(binary.cache.prepare({ name: 'Binary.ass', url: binaryUrl, remote: true }), /binary/i);
  assert.equal(binary.files.size, 0, 'rejected cache file is removed');

  const largeUrl = 'http://phone/Large.srt';
  const large = harness({ maxFileBytes: 32, responses: { [largeUrl]: { sample: srt('large'), size: 100 } } });
  await assert.rejects(large.cache.prepare({ name: 'Large.srt', url: largeUrl, remote: true }), /too large/i);
  await assert.rejects(large.cache.prepare({ name: 'Movie.txt', url: 'http://phone/Movie.txt', remote: true }), /Supported subtitle formats/i);
});

test('TTL/count/byte pruning is LRU and never deletes the active cached track', async () => {
  const urls = ['http://phone/A.srt', 'http://phone/B.srt', 'http://phone/C.srt'];
  const responses = Object.fromEntries(urls.map(url => [url, { sample: srt(url), size: 50 }]));
  const h = harness({ responses, maxCount: 2, maxBytes: 100, ttlMs: 100 });
  const a = await h.cache.prepare({ name: 'A.srt', url: urls[0] });
  h.cache.setActive(a.path);
  h.tick();
  const b = await h.cache.prepare({ name: 'B.srt', url: urls[1] });
  h.tick();
  const c = await h.cache.prepare({ name: 'C.srt', url: urls[2] });
  const afterLimit = h.cache.snapshot().entries;
  assert(afterLimit[a.id], 'active entry survives size/count pruning');
  assert(afterLimit[c.id], 'newest entry survives LRU pruning');
  assert.equal(afterLimit[b.id], undefined);

  h.setTime(1200);
  await h.cache.prune();
  assert(h.cache.snapshot().entries[a.id], 'expired active entry remains protected');
  assert.equal(h.cache.snapshot().entries[c.id], undefined, 'expired inactive entry is removed');
  h.cache.setActive('');
  await h.cache.prune();
  assert.equal(Object.keys(h.cache.snapshot().entries).length, 0);
});

test('metadata and verified files recover as cache hits after app restart', async () => {
  const url = 'http://phone/Restart.sami';
  const sharedFiles = new Map();
  const sharedStore = new Map();
  const responses = { [url]: { sample: '<SAMI><BODY><SYNC Start=1000>Hello</SYNC></BODY></SAMI>' } };
  const first = harness({ files: sharedFiles, stored: sharedStore, responses });
  const saved = await first.cache.prepare({ name: 'Restart.sami', url });
  assert.equal(first.downloads.length, 1);

  const restarted = harness({ files: sharedFiles, stored: sharedStore, responses });
  await restarted.cache.recover();
  const recovered = await restarted.cache.prepare({ name: 'Restart.sami', url });
  assert.equal(recovered.cacheHit, true);
  assert.equal(recovered.path, saved.path);
  assert.equal(restarted.downloads.length, 0);
});

test('manual cache clearing reports reclaimed space and protects the active subtitle', async () => {
  const urls = ['http://phone/Active.srt', 'http://phone/Inactive.srt'];
  const responses = Object.fromEntries(urls.map(url => [url, { sample: srt(url), size: 64 }]));
  const h = harness({ responses });
  const active = await h.cache.prepare({ name: 'Active.srt', url: urls[0] });
  const inactive = await h.cache.prepare({ name: 'Inactive.srt', url: urls[1] });
  h.cache.setActive(active.path);
  const first = await h.cache.clear();
  assert.deepEqual(first, { removed: 1, removedBytes: 64, failed: 0, failedBytes: 0, remaining: 1, remainingBytes: 64, activeProtected: true });
  assert(h.cache.snapshot().entries[active.id]);
  assert.equal(h.cache.snapshot().entries[inactive.id], undefined);
  h.cache.setActive('');
  const second = await h.cache.clear();
  assert.equal(second.removed, 1);
  assert.equal(second.remaining, 0);
});

test('cache clearing reports only files actually removed and metadata quota failure does not block playback', async () => {
  const url = 'http://phone/Resilient.srt';
  const h = harness({ responses: { [url]: { sample: srt('Resilient'), size: 72 } } });
  h.store.setItem = () => { throw new Error('quota'); };
  const prepared = await h.cache.prepare({ name: 'Resilient.srt', url });
  assert.equal(prepared.cacheHit, false, 'valid subtitles remain usable when only cache metadata cannot persist');
  h.adapter.remove = async () => { throw new Error('filesystem busy'); };
  const result = await h.cache.clear();
  assert.equal(result.removed, 0);
  assert.equal(result.removedBytes, 0);
  assert.equal(result.failed, 1);
  assert.equal(result.failedBytes, 72);
  assert.equal(result.remaining, 1);
  assert(h.cache.snapshot().entries[prepared.id], 'failed deletion stays indexed for a truthful retry');
});

test('quota pruning counts only successful deletion and keeps trying eligible LRU entries', async () => {
  const urls = ['http://phone/Oldest.srt', 'http://phone/Middle.srt', 'http://phone/Newest.srt'];
  const responses = Object.fromEntries(urls.map(url => [url, { sample: srt(url), size: 50 }]));
  const h = harness({ responses, maxCount: 2, maxBytes: 100, ttlMs: 10000 });
  const oldest = await h.cache.prepare({ name: 'Oldest.srt', url: urls[0] });
  h.tick();
  const middle = await h.cache.prepare({ name: 'Middle.srt', url: urls[1] });
  const originalRemove = h.adapter.remove;
  h.adapter.remove = async path => {
    if (path === oldest.path) throw new Error('oldest file is busy');
    return originalRemove(path);
  };
  h.tick();
  const newest = await h.cache.prepare({ name: 'Newest.srt', url: urls[2] });
  const entries = h.cache.snapshot().entries;
  assert(entries[oldest.id], 'failed LRU deletion remains truthfully indexed');
  assert.equal(entries[middle.id], undefined, 'pruning tries the next eligible LRU entry after a failure');
  assert(entries[newest.id], 'newest downloaded subtitle remains cached');
  const result = await h.cache.prune();
  assert.equal(result.overLimit, false);
  assert.equal(result.count, 2);
});

test('all documented sidecar formats have explicit validation policies', () => {
  const samples = {
    srt: srt('SRT'),
    vtt: 'WEBVTT\n\n00:01.000 --> 00:02.000\nVTT',
    ass: '[Script Info]\n[Events]\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,ASS',
    ssa: '[Script Info]\nDialogue: Marked=0,0:00:01.00,0:00:02.00,Default,SSA',
    smi: '<SAMI><SYNC Start=1000>SMI</SYNC></SAMI>',
    sami: '<SAMI><SYNC Start=1000>SAMI</SYNC></SAMI>'
  };
  for (const [extension, sample] of Object.entries(samples)) {
    assert.doesNotThrow(() => cacheModule.validateInspection(extension, { size: Buffer.byteLength(sample), sample }, 4096));
  }
});
