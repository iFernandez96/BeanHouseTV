'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const logging = require('../js/structured-logging');

const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const report = fs.readFileSync(require.resolve('../docs/cycle-6-loop-3-tv-discrepancy.md'), 'utf8');

function functionSource(name) {
  const match = app.match(new RegExp('  function ' + name + '\\([^\\n]+'));
  assert(match, `missing ${name}`);
  return match[0];
}

// Exit owns every pending callback-style native operation. Cancellation must
// detach it from the registry and make timeout plus late success/failure inert.
{
  let success, failure, timer, clears = 0;
  const results = [];
  const context = {
    nativeCallbackCancels: [],
    setTimeout(callback) { timer = callback; return 23; },
    clearTimeout(id) { if (id === 23) clears += 1; },
    Error, Number, Math
  };
  vm.createContext(context);
  vm.runInContext(`${functionSource('boundedNativeCallback')}\n${functionSource('cancelNativeCallbacks')}\nthis.start=boundedNativeCallback;this.cancelAll=cancelNativeCallbacks;`, context);
  context.start(
    (resolve, reject) => { success = resolve; failure = reject; },
    value => results.push(['success', value]),
    error => results.push(['error', error]),
    'Pending storage work', 50
  );
  assert.equal(context.nativeCallbackCancels.length, 1);
  assert.equal(context.cancelAll(), 1);
  assert.equal(context.nativeCallbackCancels.length, 0);
  success('late');
  failure(new Error('late'));
  timer();
  assert.deepEqual(results, []);
  assert.equal(clears, 1);
}

// The active XHR diagnostic is explicitly detached and aborted on shutdown.
{
  let aborted = 0;
  const request = {
    onreadystatechange() {}, onload() {}, onerror() {}, ontimeout() {},
    abort() { aborted += 1; }
  };
  const context = { networkDiagnosticRequest: request };
  vm.createContext(context);
  vm.runInContext(`${functionSource('abortNetworkDiagnostic')}\nthis.abortDiagnostic=abortNetworkDiagnostic;`, context);
  assert.equal(context.abortDiagnostic(), true);
  assert.equal(context.networkDiagnosticRequest, null);
  assert.equal(aborted, 1);
  for (const key of ['onreadystatechange', 'onload', 'onerror', 'ontimeout']) assert.equal(request[key], null);
  assert.equal(context.abortDiagnostic(), false);
}

// Final adversarial boundary: representations that are structured only inside
// a free-form string are fully removed, including trailing whitespace values.
{
  const secrets = [
    'quoted two word password', 'cookie-value', 'profile-value',
    'url-user', 'url-password', 'person@example.com', 'Example Person', '555 444 3333'
  ];
  const item = logging.envelope({
    severity: 'ERROR', component: 'app', operation: 'adversarial', route: 'settings',
    details: {
      json: '{"password":"quoted two word password"}',
      headers: 'Cookie: sid=cookie-value; profile=profile-value\nX-Safe: yes',
      url: 'https://' + 'url-user:url-password@' + 'sender.example.test/api?email=person%40example.com',
      email: 'person@example.com',
      labels: 'username=Example Person, phone=555 444 3333'
    },
    error: new Error('Authorization: Custom raw-credential')
  });
  const serialized = JSON.stringify(item);
  for (const secret of secrets) assert(!serialized.includes(secret), `free-form secret leaked: ${secret}`);
  assert(serialized.includes('[REDACTED]'));
}

// Final player hierarchy is executable source, not an override/dead renderer.
assert.equal((app.match(/  function playerMarkup\(/g) || []).length, 1);
assert(!app.includes('playerMarkupWithState'));
const markup = functionSource('playerMarkup');
assert.equal((markup.match(/<button[^>]+data-player="/g) || []).length, 8);
for (const advanced of ['audio', 'subtitles', 'repeat', 'speed', 'display', 'info']) {
  assert(!markup.includes(`data-player="${advanced}"`));
}
for (const contract of [
  "var attempt=playbackId", "!playing||playbackId!==attempt",
  "returnFromPlayerMenu(menu.dataset.menu)", "showPlayerQueueMenu(focusValue)",
  "neighbor?neighbor.queueId+':remove':'close'",
  'cancelNativeCallbacks()', 'abortNetworkDiagnostic()',
  'deviceRequestId++', 'preparationGeneration++', 'sourceChoiceGeneration++',
  "releaseTransferAdmission(exitingAdmission,'app_exit',false)",
  'clearInterval(resumeCheckpointTimer)', 'clearInterval(transferStallTimer)',
  'clearInterval(logFlushInterval)', 'removeStorageStateChangeListener',
  "document.addEventListener('visibilitychange',function(){if(appExiting)return;",
  "setTimeout(function(){if(appExiting)return;document.querySelector('[data-route=\"home\"]')"
]) assert(app.includes(contract), `missing final player contract: ${contract}`);

// One append/upload root and the common global-failure boundary prevent bypass.
assert.equal((app.match(/logQueue\.push/g) || []).length, 1);
assert.equal((app.match(/fetchWithTimeout\(desktopUrl\('\/api\/logs'/g) || []).length, 1);
assert(app.includes('window.onerror=function'));
assert(app.includes("window.addEventListener('unhandledrejection'"));
assert(app.includes('function migrateRestoredLogQueue'));
assert(app.includes("events:structuredLogging?batch.map(structuredLogging.uploadEnvelope):batch"));
assert(app.includes("details:{logging_unavailable:true}"));
assert(app.includes("error&&error.name||'Error'"));

for (let index = 1; index <= 24; index += 1) {
  assert(report.includes(`C6D-${String(index).padStart(2, '0')}`), `missing final report row C6D-${index}`);
}
for (const heading of [
  'Final player discrepancy re-audit',
  'Final structured-logging discrepancy re-audit',
  'Final lifecycle discrepancy re-audit',
  'Mandatory post-fix re-audit',
  'Verification'
]) assert(report.includes(`## ${heading}`), `missing final report section ${heading}`);

console.log('BeanHouseTV Cycle 6 Loop 3 final discrepancy contracts passed');
