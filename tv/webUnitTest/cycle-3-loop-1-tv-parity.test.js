'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');

const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const matrix = fs.readFileSync(require.resolve('../docs/cycle-3-loop-1-tv-parity.md'), 'utf8');

// Filter and sort are direct D-pad choices with selected state and a named dialog.
for (const contract of [
  'function showLibraryViewMenu(kind)',
  "{value:'all',label:'All'}",
  "{value:'continue',label:'Continue'}",
  "{value:'recent',label:'Recent'}",
  "{value:'size',label:'Size'}",
  'aria-labelledby="library-view-title"',
  'data-library-view-choice=',
  "showLibraryViewMenu('filter')",
  "showLibraryViewMenu('sort')",
  'bindLibraryViewMenus()'
]) assert(app.includes(contract), `missing direct library choice contract: ${contract}`);

// Terminal history has one stable state vocabulary and retains explanatory detail.
assert(!app.includes("addTransferHistory(pending.name,'Canceled during admission')"));
assert(!app.includes("addTransferHistory(queued.name,'Canceled in queue')"));
assert(app.includes("addTransferHistory(pending.name,'Canceled',{message:'Canceled during admission',destination:pending.destinationRoot||'videos'})"));
assert(app.includes("addTransferHistory(queued.name,'Canceled',{message:'Canceled in queue',destination:queued.destination||'videos'})"));

// Every direct path that releases the active slot gives the durable system FIFO
// another chance, while shutdown cannot begin new work.
assert(app.includes('function startNextTransfer(){if(appExiting||'));
for (const functionName of ['sendChannel', 'pauseDirectTransfer', 'abortLegacyTransfer', 'saveDirectResult']) {
  const start = app.indexOf(`function ${functionName}(`);
  const end = app.indexOf('\n', start);
  assert(start >= 0 && app.slice(start, end).includes('startNextTransfer'), `${functionName} must release queued work`);
}
assert(app.includes('removePartialFile(path,function(){setTimeout(startNextTransfer,0);})'), 'failed/canceled direct cleanup must finish before capacity is rechecked');

// Manual diagnostic upload has a visible, inert busy state and terminal result.
for (const contract of [
  'logFlushBusy=false,logManualSend=false',
  'function finishManualLogSend(success,message)',
  "send.disabled=true;send.textContent='Sending…';send.setAttribute('aria-busy','true')",
  "finishManualLogSend(true,'TV diagnostics sent.')",
  "finishManualLogSend(false,'Diagnostics could not be sent. They remain queued for retry.')",
  "logManualSend=true;logEvent('INFO','ui','diagnostics_send_requested'"
]) assert(app.includes(contract), `missing manual diagnostic feedback contract: ${contract}`);

for (const id of ['C3TV-03', 'C3TV-14', 'C3TV-15', 'C3TV-22']) {
  assert(matrix.includes(id), `missing parity matrix row ${id}`);
}

console.log('BeanHouseTV Cycle 3 Loop 1 parity contracts passed');
