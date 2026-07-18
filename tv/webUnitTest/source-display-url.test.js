'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const app=fs.readFileSync(path.join(__dirname,'..','js','app.js'),'utf8');
const photo=require('../js/photo-view.js');

test('remote images use display URL while retaining original-byte metadata',()=>{
  assert.match(app,/originalUrl=String\(entry\.originalUrl\|\|entry\.url\|\|''\)/);
  assert.match(app,/displayUrl=String\(entry\.displayUrl\|\|originalUrl\)/);
  assert.match(app,/remoteUrl:kind==='image'\?displayUrl:originalUrl/);
  assert.match(app,/originalRemoteUrl:originalUrl/);
  assert.match(app,/media\.mediaType==='image'\?\(media\.displayUrl\|\|media\.remoteUrl\):media\.remoteUrl/);
});

test('failed fitted image leaves the thumbnail preview intact',()=>{
  assert.equal(photo.handoffDecision(true,false,true),'keep-preview');
  assert.equal(photo.handoffDecision(true,false,false),'keep-surface');
  assert.match(app,/item\.media\.originalRemoteUrl\?item\.media\.originalRemoteUrl:item\.url/);
});
