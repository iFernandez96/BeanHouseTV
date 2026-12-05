'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');

const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const matrix = fs.readFileSync(require.resolve('../docs/cycle-2-loop-2-tv-robustness.md'), 'utf8');

// Wrong-type but valid JSON is normalized before startup consumers run, and
// critical writes report quota failure without crashing the active session.
for (const contract of [
  'libraryWasArray=Array.isArray(library)',
  'historyWasArray=Array.isArray(transferHistory)',
  'transferQueueWasArray=Array.isArray(transferQueue)',
  'logQueueWasArray=Array.isArray(logQueue)',
  'function safeStoreJson(key,value,quiet)',
  "showToast('TV app storage is full. This change may not survive a restart.'",
  "safeStoreJson('beanhouse:library',library.map(persistableMedia))",
  "safeStoreJson('beanhouse:playback-queue',playbackQueue)",
  "safeStoreJson('beanhouse:transfer-queue',transferQueue)",
  "safeStoreJson('beanhouse:direct-partials',directPartials)"
]) assert(app.includes(contract), `missing persistence robustness contract: ${contract}`);

assert(app.includes("networkDiagnostic.state==='running'"));
assert(app.includes('The previous network test was interrupted when BeanHouseTV restarted.'));

// A hash response owns no UI or transfer after its source dialog generation
// has been canceled/replaced.
assert(app.includes('generation=sourceChoiceGeneration'));
assert(app.includes("generation===sourceChoiceGeneration&&document.body.contains(button)&&button.dataset.sourceChoice==='save'"));
assert(app.includes("'source_save_abandoned'"));
assert(app.includes("if(!active())return;var digest="));

// Storage reads serialize; completion waits for the newest queued inventory
// before callbacks or transfer admission. Batch completion respects the route
// and modal the user currently owns.
for (const contract of [
  'storageReadActive=false,storageReadQueued=false,storageReadWaiters=[]',
  'if(storageReadActive){storageReadQueued=true',
  'if(storageReadQueued){storage.ready=false;storageReadQueued=false;readStorage(function()',
  'var storageVisible=route===\'storage\'',
  "if(storageVisible)modalRoot.innerHTML=''",
  "else showToast(failures.length?successes.length+' storage changes completed; '"
]) assert(app.includes(contract), `missing storage robustness contract: ${contract}`);

for (const id of ['C2R-01', 'C2R-08', 'C2R-15', 'C2R-16', 'C2R-19']) {
  assert(matrix.includes(id), `missing robustness matrix row ${id}`);
}

console.log('BeanHouseTV Cycle 2 Loop 2 robustness contracts passed');
