'use strict';
// Ten-foot UX: page-entry focus never disappears, never lands on a destructive
// control, and every dialog/list control carries the shared focus style.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const app=fs.readFileSync(require.resolve('../js/app.js'),'utf8');
const css=fs.readFileSync(require.resolve('../css/app.css'),'utf8');

function focusFirstSource(){
  const start=app.indexOf('function focusFirst(){');
  assert(start>0,'focusFirst must remain extractable');
  return app.slice(start,app.indexOf('\n',start));
}
// present: selector -> control name. A query matches the first comma-separated
// alternative (in selector order) that is present on the fake page.
function harness(state,present){
  const focused=[];
  const node=name=>({name,focus(){focused.push(name);}});
  const lookup=selector=>{
    const parts=String(selector).split(',');
    for(const part of parts)if(present[part])return node(present[part]);
    return null;
  };
  const context=Object.assign({route:'home',sourceError:'',remoteLoading:false,remoteSourceId:null,pendingSourceControl:null,
    restoreFocusedControl(){return false;},page:{querySelector:lookup},
    document:{querySelector(selector){return selector==='.nav-item.active:not([disabled])'?node('active-nav'):null;}}},state);
  vm.createContext(context);
  vm.runInContext(focusFirstSource()+'\nfocusFirst();',context);
  return focused;
}
const anyButton='button:not([disabled]):not(.danger)';

test('a failed Sources page opens on Retry, not on the toolbar above it',()=>{
  assert.deepEqual(harness({route:'sources',sourceError:'offline'},{'.empty [data-action="retry-source"]:not([disabled])':'retry',[anyButton]:'next-up'}),['retry']);
  assert.deepEqual(harness({route:'sources',sourceError:'not connected'},{'.empty button:not([disabled])':'set-up-connection',[anyButton]:'next-up'}),['set-up-connection']);
});

test('Up Next and Transfers keep a focused control when nothing is playable',()=>{
  assert.deepEqual(harness({route:'queue'},{[anyButton]:'clear-history'}),['clear-history']);
  assert.deepEqual(harness({route:'queue'},{}),['active-nav']);
  assert.deepEqual(harness({route:'transfers'},{}),['active-nav']);
  assert.deepEqual(harness({route:'transfers'},{'[data-transfer="pause"]:not([disabled])':'pause',[anyButton]:'other'}),['pause']);
});

test('the generic page-entry fallback never chooses a destructive button',()=>{
  const source=focusFirstSource();
  assert(source.includes("page.querySelector('button:not([disabled]):not(.danger),input:not([disabled])')"));
  assert(!source.includes('if(!first)return;'),'focus must not be silently dropped');
});

test('an arrow press with nothing focused enters the page before the sidebar',()=>{
  assert(app.includes("items.filter(function(item){return page&&page.contains(item);})[0]||document.querySelector('.nav-item.active:not([disabled])')||items[0]"));
});

test('re-selecting Sources after a failure retries instead of showing the stale error',()=>{
  assert(app.includes("if(item.dataset.route==='sources'&&sourceError&&!remoteLoading){if(remoteSourceId===null)loadSources();else loadSourcePath();return;}"));
});

test('destructive confirm buttons use the shared button and focus styling',()=>{
  assert(!/class="danger"/.test(app),'a bare .danger button has no padding, size or focus ring');
  assert(!app.includes("?'danger':"));
  assert(app.includes('<button class="secondary danger" data-exit="confirm">Exit</button>'));
  assert(app.includes('<button class="secondary danger" data-partial-delete="confirm">'));
  assert(app.includes("(kind==='delete'?'secondary danger':'primary')"));
});

test('saved-video rows show the app focus ring',()=>{
  assert.match(css,/\.storage-cleanup-row:focus\{outline:3px solid #fff1d3;outline-offset:2px;box-shadow:0 0 0 6px rgba\(230,123,71,\.3\)\}/);
  assert(css.includes('.primary:focus,.secondary:focus,.tile:focus,.toggle-row:focus{border-color:transparent;outline:3px solid #fff1d3;outline-offset:2px;box-shadow:0 0 0 6px rgba(230,123,71,.3)}'),'row focus mirrors the shared button focus');
});

// "Play all" replaces the whole Up Next list with one OK press, so it must
// never be where focus lands when a page or folder opens.
test('Library opens on the first video, not on Play all',()=>{
  const playAll={[anyButton]:'play-all'};
  assert.deepEqual(harness({route:'library'},{'.library-grid [data-detail]:not([disabled])':'first-video',...playAll}),['first-video']);
  assert.deepEqual(harness({route:'library'},{'[data-action="clear-library-view"]:not([disabled])':'clear-filters',...playAll}),['clear-filters'],'no matches: the safe control is Clear filters');
  assert.deepEqual(harness({route:'library'},{[anyButton]:'browse-sources'}),['browse-sources'],'empty library: the only control');
});

test('a source folder opens on its first item; an empty folder on the Up card',()=>{
  const playAll={[anyButton]:'play-all'};
  assert.deepEqual(harness({route:'sources',remoteSourceId:'pc'},{'.source-grid [data-source-dir]:not([disabled])':'first-folder','.source-grid button:not([disabled])':'up-card',...playAll}),['first-folder']);
  assert.deepEqual(harness({route:'sources',remoteSourceId:'pc'},{'.source-grid [data-stream]:not([disabled])':'first-video',...playAll}),['first-video']);
  assert.deepEqual(harness({route:'sources',remoteSourceId:'pc'},{'.source-grid button:not([disabled])':'up-card',...playAll}),['up-card']);
  assert.deepEqual(harness({route:'sources'},{'[data-source]:not([disabled])':'first-source'}),['first-source']);
});
