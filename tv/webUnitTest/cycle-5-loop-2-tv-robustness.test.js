'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const matrix = fs.readFileSync(require.resolve('../docs/cycle-5-loop-2-tv-robustness.md'), 'utf8');

function functionSource(name) {
  const match = app.match(new RegExp('  function ' + name + '\\([^\\n]+'));
  assert(match, `missing ${name}`);
  return match[0];
}

// A single classified timeout primitive bounds every Fetch workflow and still
// works when the older TV runtime has no AbortController.
for (const contract of [
  'function fetchWithTimeout(url,options,timeoutMs,label)',
  'new window.AbortController()',
  "error.name='RequestTimeoutError'",
  "error.code='REQUEST_TIMEOUT'",
  'if(settled)return;settled=true',
  'fetch(url,requestOptions).then'
]) assert(app.includes(contract), `missing bounded Fetch primitive: ${contract}`);

assert.equal((app.match(/\bfetch\(/g) || []).length, 1, 'raw Fetch must remain isolated inside the timeout primitive');
for (const contract of [
  "fetchWithTimeout(desktopUrl('/api/logs'),{method:'POST'",
  "},15000,'Diagnostic upload')",
  "fetchWithTimeout(desktopUrl('/api/devices?token='+encodeURIComponent(sourceToken)),{},12000,'Device refresh')",
  "fetchWithTimeout(desktopUrl('/api/prepare/'+encodeURIComponent(preparation.id)+'?token='+encodeURIComponent(sourceToken)),{headers:{Accept:'application/json'}},10000,'Preparation status')",
  "},30000,'Preparation request')",
  "},15000,'Preparation cancellation')",
  "fetchWithTimeout(entry.hashUrl,{headers:{Accept:'application/json'}},10000,'Integrity check')",
  "fetchWithTimeout(entry.probeUrl,{},10000,'Compatibility check')",
  "fetchWithTimeout(desktopUrl('/api/sources?token='+encodeURIComponent(sourceToken)),{},12000,'Source refresh')",
  "fetchWithTimeout(url,{_abortOwner:catalogOwner},12000,'Source browse')"
]) assert(app.includes(contract), `missing bounded workflow: ${contract}`);
assert(app.includes('if(preparation.cancelRequested&&preparation.id)setTimeout(cancelPreparation,0)'), 'pre-acceptance cancellation must remain deferred exactly once');
assert(app.includes("preparation.cancelRequested=false;preparation.error={code:code"), 'failed start must not retain stale cancellation intent');

async function timeoutHarness(withAbort) {
  let timeoutCallback;
  let aborts = 0;
  const context = {
    Promise, Object, Math, Number, Error,
    window: {},
    fetch() { return new Promise(() => {}); },
    setTimeout(callback) { timeoutCallback = callback; return 1; },
    clearTimeout() {}
  };
  if (withAbort) context.window.AbortController = function AbortController() {
    this.signal = { test: true };
    this.abort = () => { aborts += 1; };
  };
  vm.createContext(context);
  vm.runInContext(`${functionSource('fetchWithTimeout')}\nthis.run=fetchWithTimeout;`, context);
  const pending = context.run('/hung', { method: 'POST' }, 2500, 'Catalog');
  timeoutCallback();
  await assert.rejects(pending, error => error.name === 'RequestTimeoutError' && error.code === 'REQUEST_TIMEOUT' && /Catalog timed out after 3 seconds/.test(error.message));
  assert.equal(aborts, withAbort ? 1 : 0);
}

(async () => {
  await timeoutHarness(true);
  await timeoutHarness(false);

  for (let index = 1; index <= 24; index += 1) {
    assert(matrix.includes(`C5R-${String(index).padStart(2, '0')}`), `missing robustness row ${index}`);
  }
  for (const id of ['C5R-C1', 'C5R-C2', 'C5R-C3']) assert(matrix.includes(id));

  console.log('BeanHouseTV Cycle 5 Loop 2 robustness contracts passed');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
