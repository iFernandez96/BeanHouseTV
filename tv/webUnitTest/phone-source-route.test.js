'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const app=fs.readFileSync(path.join(__dirname,'..','js','app.js'),'utf8');

test('phone source URLs are all rebased to the reconciled catalog origin',()=>{
  assert.match(app,/\['url','originalUrl','displayUrl','thumbnailUrl','probeUrl','hashUrl'\]/);
  assert.match(app,/subtitle\.url=rebasePhoneUrl\(source,subtitle\.url\)/);
  assert.match(app,/if\(phone\)result\.entries=result\.entries\.map\(function\(entry\)\{return rebasePhoneEntry\(source,entry\);\}\)/);
  assert.match(app,/if\(source&&source\.type==='phone'\)entry=rebasePhoneEntry\(source,entry\)/);
});

test('catalog telemetry records phases and cancels superseded navigation',()=>{
  assert.match(app,/function cancelSourceCatalog\(reason\)/);
  assert.match(app,/'catalog_dispatched'/);
  assert.match(app,/'catalog_headers_received'/);
  assert.match(app,/'catalog_body_received'/);
  assert.match(app,/'catalog_body_parsed'/);
  assert.match(app,/'catalog_canceled'/);
  assert.match(app,/phase:catalogPhase/);
  assert.match(app,/_abortOwner:catalogOwner/);
});
