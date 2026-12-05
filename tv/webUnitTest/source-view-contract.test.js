'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const root=path.resolve(__dirname,'..');
const app=fs.readFileSync(path.join(root,'js/app.js'),'utf8');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');

test('TV loads and applies the source page view helper',()=>{
  assert.match(html,/js\/source-view\.js/);
  assert.match(app,/sourceView\.apply\(remoteEntries,remoteFilter,remoteSort\)/);
});

test('source controls and catalog requests apply view choices before pagination',()=>{
  assert.match(app,/<p>Applies to the whole folder\.<\/p>/);
  assert.doesNotMatch(app,/before pagination|span the complete source folder/,'pagination is an implementation detail, not viewer copy');
  assert.match(app,/Filter source/);
  assert.match(app,/Sort source/);
  assert.match(app,/source_view_changed/);
  assert.match(app,/&media=/);
  assert.match(app,/&sort=/);
  assert.match(app,/&order=/);
});

test('source media card kind attribute is well formed',()=>{
  assert.match(app,/data-media-kind="'\+\(image\?'image':'video'\)\+'">/);
});
