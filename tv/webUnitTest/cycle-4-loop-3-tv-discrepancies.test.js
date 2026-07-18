'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const css = fs.readFileSync(require.resolve('../css/app.css'), 'utf8');
const matrix = fs.readFileSync(require.resolve('../docs/cycle-4-loop-3-tv-discrepancies.md'), 'utf8');

function functionSource(name) {
  const match = app.match(new RegExp('  function ' + name + '\\([^\\n]+'));
  assert(match, `missing ${name}`);
  return match[0];
}

// The viewer exposes triage detail and correlation identity, rather than only
// the event category, while treating persisted diagnostic fields as untrusted.
for (const contract of [
  "error.message||error.name||context.message||context.error||context.reason||context.detail||context.code",
  "context.transfer_id&&'transfer '+context.transfer_id",
  "context.playback_id&&'playback '+context.playback_id",
  "context.job_id&&'job '+context.job_id",
  "context.source_id&&'source '+context.source_id",
  "escapeHtml(heading)",
  "escapeHtml(detail)",
  "escapeHtml(ids)"
]) assert(app.includes(contract), `missing diagnostic detail contract: ${contract}`);

{
  const context = {
    String,
    plainObject(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); },
    escapeHtml(value) { return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  };
  vm.createContext(context);
  vm.runInContext([
    functionSource('boundedDiagnosticText'),
    functionSource('diagnosticEventSummary'),
    'this.summary=diagnosticEventSummary;'
  ].join('\n'), context);
  const rendered = context.summary({
    time: '2026-07-15T12:00:00Z',
    level: 'ERROR', component: 'transfer', event: 'download_failed',
    error: { message: '<script>failed & retry</script>' },
    context: { transfer_id: 'tx-42', playback_id: 'pb-7' }
  });
  assert.match(rendered, /transfer\.download_failed/);
  assert.match(rendered, /&lt;script&gt;failed &amp; retry&lt;\/script&gt;/);
  assert.doesNotMatch(rendered, /<script>/);
  assert.match(rendered, /transfer tx-42/);
  assert.match(rendered, /playback pb-7/);
  assert.doesNotThrow(() => context.summary(null));
  assert(context.summary({ error: { message: 'x'.repeat(500) } }).length < 500, 'pathological fields must be bounded');
}

// One event per page makes every bounded detail visible in a fixed TV viewport.
// Navigation is fully remote-operable and honestly disables impossible moves.
for (const contract of [
  'function showDiagnosticViewer(pageIndex,focusAction){var events=logQueue.slice().reverse()',
  'pages=Math.max(1,events.length)',
  'event=events[index]',
  'aria-labelledby="diagnostic-viewer-title"',
  'class="diagnostic-event-list" role="log" aria-live="polite"',
  "event?'Event '+(index+1)+' of '+events.length+' · newest first':'No queued events'",
  "event?diagnosticEventSummary(event)",
  'data-diagnostic-page="newer"',
  'data-diagnostic-page="older"',
  "(index===0?'disabled':'')",
  "(index>=pages-1?'disabled':'')",
  "newer.onclick=function(){showDiagnosticViewer(index-1,'newer');}",
  "older.onclick=function(){showDiagnosticViewer(index+1,'older');}",
  'close.onclick=closeModal',
  'else showDiagnosticViewer(0)'
]) assert(app.includes(contract), `missing paged diagnostic viewer contract: ${contract}`);

for (const contract of [
  '.diagnostic-modal{width:min(960px,88vw)}',
  '.diagnostic-event-list{min-height:300px;max-height:48vh',
  '.diagnostic-event-list strong,.diagnostic-event-list small{display:block;overflow-wrap:anywhere',
  '.diagnostic-event-list small{margin-top:14px;color:var(--muted)}'
]) assert(css.includes(contract), `missing readable diagnostic style contract: ${contract}`);

for (let index = 1; index <= 24; index += 1) {
  assert(matrix.includes(`C4D-${String(index).padStart(2, '0')}`), `missing discrepancy row ${index}`);
}
for (const id of ['C4D-C1', 'C4D-C2', 'C4D-C3']) assert(matrix.includes(id));

console.log('BeanHouseTV Cycle 4 Loop 3 discrepancy contracts passed');
