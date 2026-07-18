'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const app=fs.readFileSync(require.resolve('../js/app.js'),'utf8');

function functionSource(name){
  const match=app.match(new RegExp('  function '+name+'\\([^\\n]+'));
  assert(match,`missing ${name}`);
  return match[0];
}

function control(matches){
  return{closest(selector){return matches.includes(selector)?{}:null;}};
}

test('Sources exposes an explicit top-to-bottom queue, search, grid, pager flow',()=>{
  const context={route:'sources'};
  vm.createContext(context);
  vm.runInContext(`${functionSource('navigationGroup')}\nthis.group=navigationGroup;`,context);
  assert.equal(context.group(control(['.queue-toolbar'])),10);
  assert.equal(context.group(control(['.source-search-toolbar'])),20);
  assert.equal(context.group(control(['.source-grid'])),30);
  assert.equal(context.group(control(['.source-pager'])),40);
});

test('Library exposes view controls, queue actions, grid, and pager in visual order',()=>{
  const context={route:'library'};
  vm.createContext(context);
  vm.runInContext(`${functionSource('navigationGroup')}\nthis.group=navigationGroup;`,context);
  assert.equal(context.group(control(['.library-panel>.library-toolbar:not(.queue-toolbar):not(.source-pager)'])),10);
  assert.equal(context.group(control(['.queue-toolbar'])),20);
  assert.equal(context.group(control(['.library-panel>.library-grid'])),30);
  assert.equal(context.group(control(['.source-pager'])),40);
});

test('Play all, Shuffle, and Next stay enabled and controller-selectable in paged Sources',()=>{
  const markup=functionSource('enhancePlaybackQueueActions');
  assert.match(app,/data-queue-command="source-play-all">Play all/);
  assert.match(app,/data-queue-command="source-shuffle">Shuffle/);
  assert.match(app,/data-route="queue">Next ·/);
  assert(!/data-queue-command="source-(?:play-all|shuffle)"[^>]*disabled/.test(markup));
  assert(app.includes("else if(keyCode===13||keyCode===29443){if(document.activeElement&&document.activeElement.click)document.activeElement.click();}"));
  assert(app.includes("document.querySelectorAll('[data-route]').forEach"));
});
