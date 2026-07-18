const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');

test('source catalog diagnostics correlate lifecycle without recording names or query text', () => {
  assert.match(app, /requestRef='catalog-'/);
  assert.match(app, /'catalog_requested'.*request_id:requestRef/);
  assert.match(app, /'catalog_loaded'.*directories:counts\.directories,images:counts\.images,videos:counts\.videos,elapsed_ms:/);
  assert.match(app, /'catalog_failed'.*http_status:Number\(error\.httpStatus\)\|\|0,elapsed_ms:/);
  assert.match(app, /query_present:!!remoteQuery/);
  assert.doesNotMatch(app, /'catalog_requested',\{[^}]*query:remoteQuery/);
  assert.doesNotMatch(app, /'catalog_requested',\{[^}]*path:remotePath/);
});

test('thumbnail diagnostics summarize start, completion, retry causes, and cancellation', () => {
  assert.match(app, /'thumbnail_batch_started'/);
  assert.match(app, /'thumbnail_batch_completed'/);
  assert.match(app, /'thumbnail_batch_canceled'/);
  assert.match(app, /media_entries:mediaEntries\.length,thumbnail_urls:thumbnailEntries\.length,rendered_cards:renderedCards/);
  assert.match(app, /retries:retries,timeouts:timeouts,network_errors:networkErrors/);
  assert.match(app, /elapsed_ms:Date\.now\(\)-startedAt/);
  assert.match(app, /source&&source\.type==='phone'\?1:3/);
});
