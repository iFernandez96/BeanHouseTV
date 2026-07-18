'use strict';

// Cycle 7 hack-audit code-only fixes (host tests):
// - HK3 (03-tv-avplay): relative seekBy routes through the debounced previewSeek path.
// - F5  (07-protocol-datamodel): loadJson distinguishes corrupt from absent, quarantines
//   the corrupt raw value, and emits a structured warning instead of silent data loss.

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');

function fnSource(name) {
  const matches = [...source.matchAll(new RegExp('  function ' + name + '\\([^\\n]+', 'g'))];
  assert.equal(matches.length, 1, `${name} must have one canonical definition`);
  return matches[matches.length - 1][0];
}

test('HK3: relative seekBy delegates to the debounced previewSeek accumulator', () => {
  // The on-screen +/-10s buttons must not issue an undebounced native seekTo.
  assert.match(fnSource('seekBy'), /^  function seekBy\(delta\)\{previewSeek\(delta\);\}$/);
  // activatePlayerControl's back/forward still go through seekBy (now debounced).
  assert.match(source, /if\(action==='back'\)seekBy\(-10000\)/);
  assert.match(source, /if\(action==='forward'\)seekBy\(10000\)/);
  // The app-control relative-seek adapter also rides the debounced path.
  assert.match(source, /seekBy:function\(delta\)\{previewSeek\(delta\);\}/);
});

function buildStorageContext() {
  const store = {};
  const events = { warns: [], removed: [], logs: [] };
  const ls = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; events.removed.push(k); }
  };
  const ctx = {
    localStorage: ls, Date, String, JSON,
    console: { warn: (...a) => events.warns.push(a) },
    window: { console: { warn: (...a) => events.warns.push(a) } },
    loadJsonCorruptQueue: [],
    safeStoreText: (k, v) => { ls.setItem(k, v); return true; },
    safeRemoveStored: k => { ls.removeItem(k); return true; },
    logEvent: (...a) => { events.logs.push(a); }
  };
  vm.createContext(ctx);
  vm.runInContext(
    `${fnSource('quarantineCorruptStorage')}\n${fnSource('flushLoadJsonCorruptQueue')}\n${fnSource('loadJson')}\n` +
    'this.loadJson=loadJson;this.flush=flushLoadJsonCorruptQueue;',
    ctx);
  return { ctx, store, events };
}

test('F5: absent value falls back silently (no quarantine, no warning)', () => {
  const { ctx, store, events } = buildStorageContext();
  assert.deepEqual(ctx.loadJson('beanhouse:x', { a: 1 }), { a: 1 });
  assert.equal(events.removed.length, 0);
  assert.equal(events.logs.length, 0);
  assert.equal(Object.keys(store).length, 0);
});

test('F5: valid value parses and is returned unchanged', () => {
  const { ctx, store } = buildStorageContext();
  store['beanhouse:y'] = '[1,2,3]';
  assert.deepEqual(ctx.loadJson('beanhouse:y', []), [1, 2, 3]);
});

test('F5: corrupt value is quarantined + logged, original removed, no re-quarantine', () => {
  const { ctx, store, events } = buildStorageContext();
  store['beanhouse:z'] = '{oops not json';
  assert.deepEqual(ctx.loadJson('beanhouse:z', { def: true }), { def: true }, 'corrupt read returns fallback');
  assert.ok(events.removed.includes('beanhouse:z'), 'corrupt original is removed');
  const quarantineKeys = Object.keys(store).filter(k => k.startsWith('beanhouse:z:corrupt-'));
  assert.equal(quarantineKeys.length, 1, 'corrupt raw value is preserved under a quarantine key');
  assert.equal(store[quarantineKeys[0]], '{oops not json', 'quarantined blob is byte-preserved');
  assert.equal(events.logs.length, 1, 'a structured warning is emitted');
  assert.equal(events.logs[0][2], 'storage_value_corrupt');
  // Re-reading the now-absent key must not re-quarantine or re-warn.
  const before = Object.keys(store).length;
  ctx.loadJson('beanhouse:z', { def: true });
  assert.equal(Object.keys(store).length, before, 'no second quarantine key is created');
});

test('F5: boot-time corruption buffers the warning until logging is ready', () => {
  const { ctx, store, events } = buildStorageContext();
  // Simulate the log subsystem not yet being available (as during var init).
  ctx.logEvent = () => { throw new Error('logging not ready'); };
  store['beanhouse:early'] = 'not-json-at-all';
  ctx.loadJson('beanhouse:early', null);
  assert.equal(events.logs.length, 0, 'the warning is buffered, not lost, while logging is down');
  assert.equal(ctx.loadJsonCorruptQueue.length, 1, 'buffered corruption event is queued');
  // Once logging is ready, the flush replays the buffered warning.
  ctx.logEvent = (...a) => { events.logs.push(a); };
  ctx.flush();
  assert.equal(events.logs.length, 1, 'buffered warning is replayed on flush');
  assert.equal(ctx.loadJsonCorruptQueue.length, 0, 'queue drains after flush');
});

test('F5: boot flush is wired before the app_start log event', () => {
  assert.match(source, /flushLoadJsonCorruptQueue\(\);logEvent\('INFO','app','app_start'/);
});
