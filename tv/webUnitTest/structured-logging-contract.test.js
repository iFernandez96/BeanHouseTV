'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const logging = require('../js/structured-logging');

const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
const docs = fs.readFileSync(require.resolve('../docs/structured-logging.md'), 'utf8');

function functionSource(name) {
  const match = app.match(new RegExp('  function ' + name + '\\([^\\n]+'));
  assert(match, `missing ${name}`);
  return match[0];
}

// A single schema is used for UI, request, transfer, playback, storage and
// backend-facing events while preserving legacy aliases during migration.
{
  const item = logging.envelope({
    timestamp: '2026-07-15T12:00:00.000Z', monotonicMs: 123,
    severity: 'warn', component: 'player', operation: 'seek_failed', route: 'library',
    sessionId: 'session-1', requestId: 'request-2', attemptId: 'playback-3',
    details: { playback_id: 'playback-3', position_ms: 10 },
    error: new Error('decode failed'), appVersion: '0.5.3'
  });
  assert.deepEqual(
    Object.keys(item).filter(key => ['timestamp','severity','correlation_id','request_id','attempt_id','component','route','operation','details','error'].includes(key)),
    ['timestamp','severity','correlation_id','request_id','attempt_id','component','route','operation','details','error']
  );
  assert.equal(item.correlation_id, 'playback-3');
  // Stored envelopes are lean: compatibility aliases exist only in the upload copy.
  for (const alias of ['level', 'event', 'context', 'time']) assert(!(alias in item), `stored envelope must not carry alias ${alias}`);
  const upload = logging.uploadEnvelope(item);
  assert.equal(upload.level, item.severity);
  assert.equal(upload.event, item.operation);
  assert.strictEqual(upload.context, item.details);
  assert.equal(upload.time, item.timestamp);
  assert.equal(item.error.message, 'decode failed');
  assert.doesNotThrow(() => new Date(logging.envelope({ timestamp: 'invalid' }).timestamp).toISOString());
}

// Secrets are removed by key and by string pattern, including nested objects,
// authorization headers, URLs, errors, circular values and oversized payloads.
{
  const circular = { token: 'raw-token', nested: {} };
  circular.nested.parent = circular;
  const item = logging.envelope({
    severity: 'ERROR', component: 'source', operation: 'request_failed', route: 'sources',
    details: {
      authorization: 'Bearer abc.def.ghi', password: 'hunter2', cookie: 'session=raw', accessToken: 'camel-secret',
      url: 'http://house/api?token=plain-token&name=movie',
      note: 'Authorization: Bearer secret-value password=still-secret',
      json: '{"password":"two word secret","email":"person@example.com"}',
      headers: 'Cookie: session=cookie-secret; profile=user-secret\nX-Trace: safe',
      userInfo: 'https://' + 'private-user:private-pass@' + 'sender.example.test/path',
      identity: 'username=Example Person, phone=555 111 2222', circular,
      large: 'x'.repeat(900), many: Array.from({ length: 30 }, (_, index) => index)
    },
    error: { name: 'FetchError', message: 'failed /api?api_key=top-secret', stack: 'Bearer stack-secret' }
  });
  const serialized = JSON.stringify(item);
  for (const secret of ['abc.def.ghi','hunter2','session=raw','camel-secret','plain-token','secret-value','still-secret','two word secret','person@example.com','cookie-secret','user-secret','private-user','private-pass','Example Person','555 111 2222','raw-token','top-secret','stack-secret']) {
    assert(!serialized.includes(secret), `secret leaked: ${secret}`);
  }
  assert(serialized.includes('[REDACTED]'));
  assert(serialized.includes('[CIRCULAR]'));
  assert(item.details.large.length <= 512);
  assert(item.details.many.length <= 21);
}

// Correlation is deterministic and stable deduplication ignores object key order.
{
  const a = logging.envelope({ severity: 'ERROR', component: 'transfer', operation: 'write_failed', sessionId: 's', details: { transfer_id: 't-1', b: 2, a: 1 } });
  const b = logging.envelope({ severity: 'ERROR', component: 'transfer', operation: 'write_failed', sessionId: 's', details: { a: 1, b: 2, transfer_id: 't-1' } });
  assert.equal(a.correlation_id, 't-1');
  assert.equal(a.attempt_id, 't-1');
  assert.equal(logging.dedupKey(a), logging.dedupKey(b));
}

// Exercise the actual TV log root: it sanitizes before persistence/console,
// derives playback correlation, and suppresses an identical rapid error.
{
  const saved = [];
  const context = {
    structuredLogging: logging, route: 'sources', logSession: 'tv-session', logDedup: {},
    diagnosticHealth: { dropped: 0, suppressed: 0 }, logQueue: [],
    persistDiagnosticHealth() { saved.push('health'); }, safeStoreJson() { saved.push('queue'); },
    persistLogQueue() { saved.push('queue'); },
    window: { console: { error() {} } }, flushLogs() { saved.push('flush'); }, Date, Number, String, Object, Math
  };
  vm.createContext(context);
  vm.runInContext(`${functionSource('suppressDuplicateLog')}\n${functionSource('logEvent')}\nthis.write=logEvent;`, context);
  const error = new Error('request failed ?token=do-not-log');
  context.write('ERROR', 'player', 'open_failed', { playback_id: 'pb-9', authorization: 'Bearer no-log' }, error);
  context.write('ERROR', 'player', 'open_failed', { playback_id: 'pb-9', authorization: 'Bearer no-log' }, error);
  assert.equal(context.logQueue.length, 1);
  assert.equal(context.diagnosticHealth.suppressed, 1);
  assert.equal(context.logQueue[0].correlation_id, 'pb-9');
  assert(!JSON.stringify(context.logQueue[0]).includes('do-not-log'));
  assert(!JSON.stringify(context.logQueue[0]).includes('no-log'));
}

// The dedup index is hard-capped even if more than 500 distinct failures arrive
// inside the aging window.
{
  const context = {
    structuredLogging: logging, logDedup: {}, diagnosticHealth: { suppressed: 0 },
    persistDiagnosticHealth() {}, Number, Object, Math
  };
  for (let index = 0; index < 510; index += 1) context.logDedup[`old-${index}`] = 1000 + index;
  vm.createContext(context);
  vm.runInContext(`${functionSource('suppressDuplicateLog')}\nthis.run=suppressDuplicateLog;`, context);
  const item = logging.envelope({ severity: 'ERROR', component: 'app', operation: 'bounded', correlationId: 'new' });
  context.run(item, 1600);
  assert(Object.keys(context.logDedup).length <= 500);
}

// Both global failure channels route through logEvent, retaining an Error when
// available so the same sanitizer and envelope apply.
{
  const captured = [];
  const listeners = {};
  const window = {
    addEventListener(name, handler) { listeners[name] = handler; }
  };
  const context = { window, String, logEvent(...args) { captured.push(args); } };
  const handlerLine = app.split('\n').find(line => line.includes('window.onerror=function'));
  vm.createContext(context);
  vm.runInContext(handlerLine, context);
  const windowError = new Error('window secret?token=x');
  context.window.onerror(windowError.message, 'app.js', 1, 2, windowError);
  const rejection = new Error('rejection secret?token=y');
  listeners.unhandledrejection({ reason: rejection });
  assert.equal(captured.length, 2);
  assert.equal(captured[0][2], 'window_error');
  assert.strictEqual(captured[0][4], windowError);
  assert.equal(captured[1][2], 'unhandled_rejection');
  assert.strictEqual(captured[1][4], rejection);
}

assert(html.indexOf('js/structured-logging.js') < html.indexOf('js/app.js'));
for (const contract of [
  "document.addEventListener('click',logUiInteraction,true)",
  "['WARN','ERROR'].indexOf(item.severity)",
  'diagnosticHealth.suppressed',
  'item.timestamp||item.time',
  "logQueueDirty=true;if(item.severity==='ERROR')persistLogQueue()",
  'function persistLogQueue(){if(!logQueueDirty)return true;',
  "operation:item.operation||item.event",
  'function migrateRestoredLogQueue',
  "events:structuredLogging?batch.map(structuredLogging.uploadEnvelope):batch"
]) assert(app.includes(contract), `missing logging integration: ${contract}`);

for (const heading of ['Event envelope', 'Redaction and bounds', 'Correlation', 'Deduplication and rate limiting', 'Global failures']) {
  assert(docs.includes(`## ${heading}`), `missing logging documentation: ${heading}`);
}

console.log('BeanHouseTV structured logging schema/redaction/correlation/dedup/unhandled contracts passed');
