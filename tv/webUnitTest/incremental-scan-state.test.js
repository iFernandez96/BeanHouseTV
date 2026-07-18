'use strict';

const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const source = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const start = source.indexOf('function boundedNativeCallback');
const end = source.indexOf('function queueVisibleThumbnails', start);
assert(start >= 0 && end > start, 'incremental scan helpers must remain extractable');

const storage = new Map();
const timers = [];
const tree = {
  videos: [
    { name: 'a.mp4', isDirectory: false, fileSize: 10, modified: new Date(10) },
    { name: 'b.mkv', isDirectory: false, fileSize: 20, modified: new Date(20) },
    { name: 'shows', isDirectory: true }
  ],
  'videos/shows': [
    { name: 'episode.mp4', isDirectory: false, fileSize: 30, modified: new Date(30) }
  ]
};
const context = {
  console, JSON, Date, Math, Array, Object, Number, String,
  localStorage: {
    setItem(key, value) { storage.set(key, value); },
    removeItem(key) { storage.delete(key); }
  },
  safeStoreJson(key, value) {
    storage.set(key, JSON.stringify(value));
    return true;
  },
  safeRemoveStored(key) {
    storage.delete(key);
    return true;
  },
  tizen: { filesystem: {
    listStorages(success) { success([]); },
    resolve(path, success, failure) {
      if (!tree[path]) return failure(new Error('missing ' + path));
      success({ listFiles(done) { done(tree[path].slice()); } });
    }
  } },
  document: { hidden: false },
  setTimeout(fn) { timers.push(fn); return timers.length; },
  clearTimeout() {},
  scanState: { active: false, visited: 0, totalVisited: 0, limit: 2, truncated: false, canceled: false, started: 0, lastPaint: 0, paintPending: false, failures: [] },
  nativeCallbackCancels: [], scanCheckpoint: null, scanResumeTimer: null, route: 'home', library: [], libraryArchive: {}, transfer: null,
  reconcileLibrary() {}, saveLibrary() {}, saveLibraryArchive() {}, render() {}, maybePaintScanProgress() {},
  isVideoName(name) { return /\.(mp4|mkv)$/i.test(name); },
  logEvent() {}
};
vm.createContext(context);
vm.runInContext(source.slice(start, end), context);

context.reconcileLibrary();
assert.strictEqual(context.scanState.truncated, true, 'first bounded chunk creates a resumable checkpoint');
assert.strictEqual(context.scanCheckpoint.current.path, 'videos');
assert.strictEqual(context.scanCheckpoint.current.offset, 2, 'cursor advances within a large directory');
assert.strictEqual(context.library.length, 2, 'first chunk merges media without waiting for a full scan');
assert(storage.has('beanhouse:scan-checkpoint'), 'checkpoint is durable');

while (timers.length) timers.shift()();
assert.strictEqual(context.scanCheckpoint, null, 'all chunks eventually clear the checkpoint');
assert.strictEqual(storage.has('beanhouse:scan-checkpoint'), false);
assert.deepStrictEqual(Array.from(context.library, item => item.path).sort(), ['videos/a.mp4', 'videos/b.mkv', 'videos/shows/episode.mp4']);
assert.strictEqual(context.scanState.totalVisited, 4, 'directories and media contribute to stable traversal progress');

console.log('BeanHouseTV incremental scan checkpoint tests passed');
