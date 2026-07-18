'use strict';

const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const source = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');

function functionSource(name) {
  const match = source.match(new RegExp('  function ' + name + '\\([^\\n]+'));
  assert(match, 'expected ' + name + ' in TV source');
  return match[0];
}

const notices = [];
const events = [];
const context = {
  storage: { ready: true, usbRoots: [] },
  library: [], libraryArchive: {}, transfer: null,
  remoteSources: [], remoteEntries: [], remoteSourceId: null,
  showToast(message, type) { notices.push({ message, type }); },
  logEvent(level, component, event, detail) { events.push({ level, component, event, detail }); },
  remoteState() { return {}; }, mediaFromRemoteEntry() { return { externalSubtitles: [] }; },
  desktopUrl(path) { return path; }, sourceToken: 'test',
  saveLibrary() {}, saveLibraryArchive() {},
  String, Number, Object, Array, Date, encodeURIComponent
};

vm.runInNewContext([
  functionSource('sourceForPath'),
  functionSource('mediaPathAvailability'),
  functionSource('mediaAvailability'),
  functionSource('queueRefAvailability'),
  functionSource('ensureMediaAvailable'),
  functionSource('resolveQueueRef'),
  functionSource('mergeIncrementalMedia'),
  'this.hooks={mediaAvailability:mediaAvailability,queueRefAvailability:queueRefAvailability,ensureMediaAvailable:ensureMediaAvailable,resolveQueueRef:resolveQueueRef,mergeIncrementalMedia:mergeIncrementalMedia};'
].join('\n'), context);

const usbItem = {
  mediaId: 'usb-movie', name: 'Movie.mkv', path: 'removable_usb1/Movies/Movie.mkv',
  source: 'removable_usb1', size: 100, modified: 50, position: 42000,
  duration: 100000, favorite: true, watched: false
};
const original = JSON.stringify(usbItem);

let availability = context.hooks.mediaAvailability(usbItem);
assert.strictEqual(availability.available, false);
assert.strictEqual(availability.pending, false);
assert.strictEqual(availability.label, 'Reconnect drive');
assert.strictEqual(JSON.stringify(usbItem), original, 'availability is derived and never mutates durable metadata');
assert.strictEqual(context.hooks.ensureMediaAvailable(usbItem, 'play'), false);
assert(notices.pop().message.includes('Reconnect removable_usb1'));
assert.strictEqual(events.pop().event, 'media_unavailable');

context.library.push(usbItem);
const ref = { queueId: 'usb-ref', mediaKey: 'local:usb-movie', mediaId: 'usb-movie', kind: 'local', path: usbItem.path, name: usbItem.name };
assert.strictEqual(context.hooks.resolveQueueRef(ref).unavailable, true, 'queued USB media is rejected before file resolution');

context.storage.usbRoots = [{ root: 'removable_usb1', state: 'MOUNTED' }];
availability = context.hooks.mediaAvailability(usbItem);
assert.strictEqual(availability.available, true, 'mounted inventory immediately restores availability');
assert.strictEqual(context.hooks.queueRefAvailability(ref).available, true);
assert.strictEqual(context.hooks.resolveQueueRef(ref).item, usbItem);
assert.strictEqual(usbItem.position, 42000);
assert.strictEqual(usbItem.favorite, true);

context.storage.usbRoots = [];
assert.strictEqual(context.hooks.mediaAvailability(usbItem).available, false, 'removal is reflected without deleting the title');
context.storage.ready = false;
assert.strictEqual(context.hooks.mediaAvailability(usbItem).pending, true);
assert.strictEqual(context.hooks.mediaAvailability({ path: 'videos/Internal.mp4' }).available, true, 'internal media stays available during USB inventory');

// A later scan of the re-mounted drive reuses archived identity metadata.
context.library.length = 0;
context.libraryArchive[usbItem.path] = usbItem;
context.hooks.mergeIncrementalMedia({ name: usbItem.name, path: usbItem.path, size: usbItem.size, modified: usbItem.modified }, 'removable_usb1', 'scan-2');
assert.strictEqual(context.library[0].position, 42000);
assert.strictEqual(context.library[0].favorite, true);
assert.strictEqual(context.library[0].watched, false);

console.log('BeanHouseTV derived USB media availability tests passed');
