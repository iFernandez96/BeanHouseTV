'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
const requestPolicy = fs.readFileSync(path.join(__dirname, '..', 'js', 'preparation-request.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'app.css'), 'utf8');

test('Prepare for TV uses the versioned idempotent backend contract', () => {
  assert.match(source, /fetchWithTimeout\(desktopUrl\('\/api\/prepare\?token='/);
  assert.match(source, /preparationKey:key,intent:intent,client:'beanhouse-tv'/);
  assert.match(source, /fetchWithTimeout\(desktopUrl\('\/api\/prepare\/'\+encodeURIComponent\(preparation\.id\)/);
  assert.match(source, /method:'DELETE'/);
  assert.match(source, /cancelRequested&&preparation\.id/);
  assert.match(requestPolicy, /if\(options\.retry\)body\.retry=true/);
  assert.match(requestPolicy, /body\.inputUrl=url;body\.name=name;body\.size=size/);
  assert.match(requestPolicy, /body\.source=sourceId;body\.path=path/);
});

test('preparation survives navigation or restart and exposes background controls', () => {
  assert.match(source, /loadJson\('beanhouse:preparation',null\)/);
  assert.match(source, /safeStoreJson\('beanhouse:preparation',preparation\)/);
  assert.match(source, /function recoverPreparation\(\)/);
  assert.match(source, /poll_resumed/);
  assert.match(source, /data-preparation-choice=\"hide\"/);
  assert.match(source, /data-preparation-choice=\"cancel\"/);
  assert.match(source, /data-preparation-choice=\"retry\"/);
});

test('ready output hands off to playback or storage admission', () => {
  assert.match(source, /function preparedMediaItem\(\)/);
  assert.match(source, /queuePlayNowMedia\(item\)/);
  assert.match(source, /startSystemDownload\(\{transferId:'prepare-'/);
  assert.match(source, /if\(!output\.size\)/);
  assert.match(source, /output\.sha256/);
  assert.match(source, /preparationKey:String\(preparation&&preparation\.preparationKey/);
  assert.match(source, /preparationJobId/);
  assert.match(source, /function playPreparedQueueCurrent\(ref,preserveContext\)/);
  assert.match(source, /queue_job_restored/);
  assert.match(source, /preparationInputSize/);
});

test('progress UI communicates phase, percent, ETA, and TV verification', () => {
  assert.match(source, /data-preparation-progress/);
  assert.match(source, /data-preparation-eta/);
  assert.match(source, /aria-label=\"Conversion progress\"/);
  assert.match(source, /verifying:'Final check'/);
  assert.match(source, /etaSeconds/);
});

test('preparation failures are graceful on screen and diagnostic in logs', () => {
  assert.match(source, /function preparationFailurePresentation\(job\)/);
  assert.match(source, /Phone unavailable/);
  assert.match(source, /technical details were saved in diagnostics/);
  assert.match(source, /surface:'preparation_dialog',error_code:failure\.code,user_message:failure\.message/);
  assert.match(source, /failureError\.name='PreparationError'/);
  assert.match(source, /surface:'toast',user_message:message/);
  assert.doesNotMatch(source, /state==='failed'\?'Conversion failed'/);
});

test('retry uses an open circular icon with TV-distance spacing', () => {
  assert.match(source, /retry:'M20 11a8 8 0 1 0-2\.34 5\.66M20 4v7h-7'/);
  assert.match(source, /class="primary icon-action retry-action"/);
  assert.match(css, /\.retry-action\{min-width:226px!important/);
  assert.match(css, /gap:17px!important/);
});
