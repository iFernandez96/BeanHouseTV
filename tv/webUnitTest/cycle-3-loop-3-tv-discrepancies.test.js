'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const matrix = fs.readFileSync(require.resolve('../docs/cycle-3-loop-3-tv-discrepancies.md'), 'utf8');

function functionSource(name) {
  const match = app.match(new RegExp('  function ' + name + '\\([^\\n]+'));
  assert(match, `missing ${name}`);
  return match[0];
}

// Durable source identity rebases media and sidecars onto the latest phone origin.
const routeContext = {
  String, Object, Array, encodeURIComponent,
  plainObject(value) { return !!value && typeof value === 'object' && !Array.isArray(value); }
};
vm.createContext(routeContext);
vm.runInContext([
  functionSource('normalizeExternalSubtitles'),
  functionSource('phoneSourceOrigin'),
  functionSource('rebasePhoneUrl'),
  functionSource('phoneMediaUrl'),
  functionSource('refreshPhoneSubtitles'),
  'this.hooks={phoneMediaUrl:phoneMediaUrl,refreshPhoneSubtitles:refreshPhoneSubtitles};'
].join('\n'), routeContext);
const phone = { catalogUrl: 'http://198.51.100.20:8790/source/catalog' };
assert.equal(routeContext.hooks.phoneMediaUrl(phone, 'folder/movie id', 'http://192.0.2.10:8790/source/media?doc=old'), 'http://198.51.100.20:8790/source/media?doc=folder%2Fmovie%20id');
const sidecars = routeContext.hooks.refreshPhoneSubtitles(phone, [
  { name: 'Remote', url: 'http://192.0.2.10:8790/source/media?doc=sub' },
  { name: 'Cached', url: 'http://192.0.2.10:8790/source/media?doc=cached', localPlaybackPath: '/tmp/cached.vtt' }
]);
assert.equal(sidecars[0].playbackPath, 'http://198.51.100.20:8790/source/media?doc=sub');
assert.equal(sidecars[1].url, 'http://198.51.100.20:8790/source/media?doc=cached');
assert.equal(sidecars[1].playbackPath, '/tmp/cached.vtt', 'a cached local sidecar must remain local');
for (const contract of [
  'url=phoneMediaUrl(source,record.sourcePath,url)',
  'url=phoneMediaUrl(source,sourcePath,url)',
  'subtitles=refreshPhoneSubtitles(source,subtitles)',
  'source=sourceDevicesById[sourceId]||remoteSources.filter'
]) assert(app.includes(contract), `missing durable phone-route contract: ${contract}`);

// Realtime route changes refresh an open catalog; malformed events cannot create a phantom phone.
for (const contract of [
  "var id=String(source.id||'');if(!id){logEvent('WARN','device','source_advertisement_ignored'",
  "routeChanged=previous&&String(previous.catalogUrl||'')!==String(source.catalogUrl||'')&&!!source.catalogUrl",
  'route_changed:!!routeChanged',
  'else if(sourceError||routeChanged)',
  "sourceError='';loadSourcePath();return;"
]) assert(app.includes(contract), `missing realtime source authority contract: ${contract}`);

// Saved-checkpoint deletion settles on the filesystem result and blocks a racing resume.
for (const contract of [
  'directReceipts=loadJson(\'beanhouse:direct-receipts\',{}),directPartialDeletes={}',
  'function deleteSavedDirectPartial(id,record,done)',
  "done(new Error('Checkpoint deletion is already in progress.'))",
  'delete directPartialDeletes[id]',
  "button.textContent='Deleting…'",
  "logEvent('ERROR','transfer','direct_partial_delete_failed'",
  "showToast('Partly received video deleted.','success')",
  'var beginFileBase=beginFile',
  'Number(meta&&meta.protocolVersion)===2&&directPartialDeletes[id]',
  "message:'The saved checkpoint is being deleted. Retry after cleanup finishes.'"
]) assert(app.includes(contract), `missing checkpoint deletion contract: ${contract}`);

{
  let mode = 'success';
  const stored = [];
  const cleanupContext = {
    String, Error, Number, Math, setTimeout, clearTimeout,
    nativeCallbackCancels: [], directPartials: {}, directPartialDeletes: {},
    persistDirectState() { stored.push('persisted'); },
    logEvent() {},
    tizen: { filesystem: { deleteFile(path, success, failure) {
      if (mode === 'success') success();
      else failure(new Error('Device busy'));
    } } }
  };
  vm.createContext(cleanupContext);
  vm.runInContext([
    functionSource('boundedNativeCallback'),
    functionSource('deleteFile'),
    functionSource('removePartialFile'),
    functionSource('deleteSavedDirectPartial'),
    'this.remove=deleteSavedDirectPartial;'
  ].join('\n'), cleanupContext);
  const first = { path: 'videos/.part-a' };
  cleanupContext.directPartials.a = first;
  let firstError = 'unsettled';
  cleanupContext.remove('a', first, error => { firstError = error; });
  assert.equal(firstError, null);
  assert.equal(cleanupContext.directPartials.a, undefined, 'checkpoint state clears only after file cleanup succeeds');
  const second = { path: 'videos/.part-b' };
  cleanupContext.directPartials.b = second;
  mode = 'failure';
  let secondError = null;
  cleanupContext.remove('b', second, error => { secondError = error; });
  assert(secondError instanceof Error);
  assert.equal(cleanupContext.directPartials.b, second, 'failed file cleanup must retain an actionable checkpoint');
  assert.equal(cleanupContext.directPartialDeletes.b, undefined, 'a failed attempt must release the in-flight guard for retry');
}

for (let index = 1; index <= 24; index += 1) {
  assert(matrix.includes(`C3D-${String(index).padStart(2, '0')}`), `missing discrepancy row ${index}`);
}
for (const id of ['C3D-C1', 'C3D-C2', 'C3D-C3']) assert(matrix.includes(id));

console.log('BeanHouseTV Cycle 3 Loop 3 discrepancy contracts passed');
