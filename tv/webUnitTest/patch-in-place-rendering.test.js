'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');

function functionSource(name) {
  const match = app.match(new RegExp('  function ' + name + '\\([^\\n]+'));
  assert(match, `missing ${name}`);
  return match[0];
}

// Whole body even for functions written across multiple lines.
function functionBlock(name) {
  const start = app.indexOf(`  function ${name}(`);
  assert(start >= 0, `missing ${name}`);
  const end = app.indexOf('\n  function ', start + 1);
  return app.slice(start, end > start ? end : undefined);
}

// Progress callbacks patch existing DOM nodes instead of rebuilding the page.
assert(app.includes("if(route==='transfers'&&!paintTransferProgress())render('transfers')"), 'download progress must try patch-in-place before a full render');
assert(!functionSource('systemDownloadListener').includes("if(route==='transfers')render('transfers')"), 'no unconditional full render from download callbacks');
assert(app.includes("if(!paintStorageOperationProgress()&&route==='storage')render('storage')"), 'per-file storage progress must try patch-in-place first');
assert(app.includes('if(!paintScanProgress())render(route)'), 'scan ticks must try patch-in-place first');

// A phase change invalidates the patched card so controls re-render.
assert(functionSource('paintTransferProgress').includes("data-transfer-live-phase"), 'transfer patching must be keyed on phase');

// render() runs brandify exactly once.
assert.equal((functionSource('render').match(/brandify\(page\)/g) || []).length, 1, 'render must brandify exactly once');

// One shared path->item index per render replaces per-card library.filter scans.
assert(functionSource('render').includes('rebuildLibraryPathIndex()'));
for (const name of ['decorateMediaAvailability', 'enhanceLibraryGrouping', 'queueVisibleThumbnails']) {
  assert(functionBlock(name).includes('libraryPathIndex['), `${name} must use the shared path index`);
  assert(!functionBlock(name).includes('library.filter(function(entry){return entry.path==='), `${name} must not rescan the library per card`);
}

// An identical re-advertisement from a phone must not repaint or re-log.
{
  let renders = 0, logs = 0, persisted = 0;
  const context = {
    plainObject(value) { return !!value && typeof value === 'object' && !Array.isArray(value); },
    // lastSeenAt is stamped at boot for every cached device; it is refreshed at most once a day.
    sourceDevicesById: { phone: { id: 'phone', name: 'Phone', online: true, available: true, catalogUrl: 'http://phone/catalog', lastSeenAt: Date.now() } },
    deviceSources: [], remoteSources: [],
    route: 'devices', remoteSourceId: null, remoteLoading: false, sourceError: '', sourceRequestId: 0,
    safeStoreJson() { persisted += 1; return true; }, logEvent() { logs += 1; },
    render() { renders += 1; }, renderDirty(target, after) { renders += 1; if (after) after(); }, loadSourcePath() {}, focusFirst() {}
  };
  vm.runInNewContext([
    functionSource('sourceDeviceList'),
    functionSource('prunedSourceDevices'),
    functionSource('sourceSeenStamp'),
    functionSource('persistSourceDevices'),
    functionSource('mergeSourceDeviceState'),
    functionSource('mergeSourceDevices'),
    functionSource('updateSourceDevice'),
    'this.update=updateSourceDevice;'
  ].join('\n'), context);
  context.update({ id: 'phone', name: 'Phone', online: true, available: true, catalogUrl: 'http://phone/catalog' });
  assert.equal(renders, 0, 'identical advertisement must not re-render');
  assert.equal(logs, 0, 'identical advertisement must not log');
  assert.equal(persisted, 0, 'identical advertisement must not rewrite the registry');
  context.update({ id: 'phone', name: 'Phone Renamed', online: true, available: true, catalogUrl: 'http://phone/catalog' });
  assert.equal(renders, 1, 'a changed advertisement still repaints');
  assert.equal(logs, 1, 'a changed advertisement still logs');
  assert.equal(persisted, 1, 'a changed advertisement still persists');
}

console.log('BeanHouseTV patch-in-place rendering contracts passed');
