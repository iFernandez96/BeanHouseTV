'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const matrix = fs.readFileSync(require.resolve('../docs/cycle-3-loop-2-tv-robustness.md'), 'utf8');

// Every untrusted roster/catalog boundary has an explicit shape contract.
for (const contract of [
  "if(!Array.isArray(items))throw new Error('Device service returned an invalid roster.')",
  "if(!Array.isArray(items))throw new Error('Source service returned an invalid device list.')",
  "if(!plainObject(result)||!Array.isArray(result.entries))throw new Error('This source returned an invalid catalog.')",
  '(Array.isArray(items)?items:[]).filter(plainObject)',
  "logEvent('ERROR','source','source_roster_failed'",
  "showToast('Could not refresh sources. Showing last known devices.','error')"
]) assert(app.includes(contract), `missing service-boundary contract: ${contract}`);

// Persisted/external subtitle data is normalized before queue or player use.
const subtitleSource = app.match(/function normalizeExternalSubtitles\(items\)\{[^\n]+?\}\n/);
assert(subtitleSource, 'normalizeExternalSubtitles helper missing');
const context = {
  plainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }
};
vm.createContext(context);
vm.runInContext(`${subtitleSource[0]};this.normalizeExternalSubtitles=normalizeExternalSubtitles;`, context);
const normalized = context.normalizeExternalSubtitles([
  null,
  'bad',
  { name: 'No path' },
  { label: 'English', url: 'https://house/sub.vtt', language: 12, forced: 1 },
  ...Array.from({ length: 20 }, (_, index) => ({ name: `Track ${index}`, playbackPath: `/tmp/${index}.vtt` }))
]);
assert.equal(normalized.length, 12, 'external subtitle inventory must be bounded');
assert.equal(normalized[0].name, 'English');
assert.equal(normalized[0].playbackPath, 'https://house/sub.vtt');
assert.equal(normalized[0].language, '12');
assert.equal(normalized[0].forced, true);
for (const contract of [
  'externalSubtitles:normalizeExternalSubtitles(item.externalSubtitles)',
  'subtitles=normalizeExternalSubtitles(record.externalSubtitles)',
  'externalSubtitleTracks=normalizeExternalSubtitles(playerItem&&playerItem.externalSubtitles)'
]) assert(app.includes(contract), `missing subtitle boundary use: ${contract}`);

// Rename/delete are one-shot and only replace UI they still own.
for (const contract of [
  "busy=false,owns=function(){return document.body.contains(applyButton);}",
  "if(busy)return;var originalExt=",
  "applyButton.textContent='Renaming…'",
  "if(owns()){modalRoot.innerHTML='';render('details');focusMediaAction('rename');}else showToast(item.name+' renamed.','success')",
  "busy=false,owns=function(){return document.body.contains(button);}",
  "button.textContent='Deleting…'",
  "if(owns()){modalRoot.innerHTML='';render('library');focusFirst();}else showToast(item.name+' deleted.','success')"
]) assert(app.includes(contract), `missing mutation ownership contract: ${contract}`);

// Corrupt direct-transfer persistence cannot survive recovery/admission.
for (const contract of [
  'function validDirectPartial(record,id)',
  'function validDirectReceipt(record,id)',
  '/^[A-Za-z0-9._-]{8,128}$/.test(String(id||\'\'))',
  'Number(record.received)<=Number(record.size)',
  'if(!validDirectReceipt(directReceipts[id],id)||Number(directReceipts[id].completedAt)<receiptCutoff)delete directReceipts[id]',
  'invalid=!validDirectPartial(record,record.id)||Number(record.updatedAt)<cutoff'
]) assert(app.includes(contract), `missing direct-state recovery contract: ${contract}`);

// XHR terminal handlers are mutually exclusive as well as route scoped.
for (const contract of [
  'requestedBase=desktopBaseUrl,settled=false',
  'function fail(message){if(settled||requestedBase!==desktopBaseUrl)return;settled=true;if(networkDiagnosticRequest===request)networkDiagnosticRequest=null;',
  'request.onload=function(){if(settled||requestedBase!==desktopBaseUrl)return;',
  "settled=true;if(networkDiagnosticRequest===request)networkDiagnosticRequest=null;networkDiagnosticComplete('success'"
]) assert(app.includes(contract), `missing network settlement contract: ${contract}`);

for (let index = 1; index <= 24; index += 1) {
  assert(matrix.includes(`C3R-${String(index).padStart(2, '0')}`), `missing robustness row ${index}`);
}
for (const id of ['C3R-C1', 'C3R-C2', 'C3R-C3']) assert(matrix.includes(id));

console.log('BeanHouseTV Cycle 3 Loop 2 robustness contracts passed');
