'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const matrix = fs.readFileSync(require.resolve('../docs/cycle-2-loop-3-tv-discrepancies.md'), 'utf8');

// Nested values in every durable object-map are validated, not just the root.
const mapStart = app.indexOf('function plainObject(value)');
const mapEnd = app.indexOf('function safeStoreJson', mapStart);
const mapContext = {};
vm.runInNewContext(app.slice(mapStart, mapEnd) + '\nthis.clean=plainObjectMap;', mapContext);
const malformed = mapContext.clean({ good: { value: 1 }, nil: null, text: 'bad', list: [] });
assert.deepStrictEqual(JSON.parse(JSON.stringify(malformed)), { good: { value: 1 } });
for (const contract of [
  'libraryArchive=plainObjectMap(libraryArchive)',
  'remotePlaybackState=plainObjectMap(remotePlaybackState)',
  'sourceDevicesById=plainObjectMap(sourceDevicesById)',
  'directPartials=plainObjectMap(directPartials)',
  'directReceipts=plainObjectMap(directReceipts)',
  'retryOffers=plainObjectMap(retryOffers)',
  "trackPreferences=plainObjectMap(loadJson('beanhouse:track-preferences',{}))"
]) assert(app.includes(contract), `missing nested persistence contract: ${contract}`);

// Clear means a durable, atomic reset of every active library restriction.
assert(app.includes("libraryQuery='';libraryFilter='all';librarySourceFilter='all';libraryFolderFilter='all'"));
for (const key of ['query', 'filter', 'source-filter', 'folder-filter']) {
  assert(app.includes(`safeStoreText('beanhouse:${key}'`), `clear must persist ${key}`);
}

// Device refresh owns explicit UI states and only the newest request may win.
for (const contract of [
  "devicesLoading=false,deviceError='',deviceRequestId=0",
  'requestId=++deviceRequestId',
  "devicesLoading=true;deviceError=''",
  'requestId!==deviceRequestId',
  'Could not refresh devices. Check the House Courier connection and retry.',
  "devicesLoading?'Refreshing':'Refresh'",
  "devicesLoading?'disabled':''"
]) assert(app.includes(contract), `missing device async contract: ${contract}`);

// System terminals and replayed direct receipts retain exact stored identity.
for (const contract of [
  "destination:destination,path:savedItem.path",
  "addTransferHistory(name,'Completed',{message:'Saved successfully',destination:destination})",
  'destination:destination,path:terminalPath',
  "receiptDestination=receiptPath.split('/')[0]||'videos'",
  'path:receiptPath,destination:receiptDestination,replayed:true'
]) assert(app.includes(contract), `missing terminal identity contract: ${contract}`);

// Diagnostic and pending-terminal JSON mutations all use the guarded path.
for (const contract of [
  "safeStoreJson('beanhouse:diagnostic-health',diagnosticHealth,true)",
  "safeStoreJson('beanhouse:diagnostics',logQueue,true)",
  "safeStoreJson('beanhouse:pending-terminals',list.slice(-50))",
  "safeStoreJson('beanhouse:last-playback-telemetry',lastPlaybackTelemetry)"
]) assert(app.includes(contract), `missing guarded diagnostic contract: ${contract}`);

for (const id of ['C2L3-01', 'C2L3-03', 'C2L3-14', 'C2L3-15', 'C2L3-19', 'C2L3-22']) {
  assert(matrix.includes(id), `missing discrepancy row ${id}`);
}

console.log('BeanHouseTV Cycle 2 Loop 3 discrepancy contracts passed');
