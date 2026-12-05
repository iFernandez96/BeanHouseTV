'use strict';
// B3: thumbnailQueued / indexing describe in-memory work only. Persisting them
// made createTvThumbnail return early forever after a restart.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const app=fs.readFileSync(path.join(__dirname,'..','js/app.js'),'utf8');
function line(prefix){
  const start=app.indexOf('\n  '+prefix);
  assert(start>=0,prefix+' must remain extractable');
  return app.slice(start+1,app.indexOf('\n',start+1));
}
function harness(extra){
  const stored={};
  const ctx=Object.assign({Object,Number,JSON,stored,library:[],libraryArchive:{},thumbnailQueue:[],thumbnailBusy:true,
    safeStoreJson(key,value){stored[key]=JSON.stringify(value);return true;},sourceForPath(p,source){return source||'Internal';},
    plainObjectMap(value){return value;},processTvThumbnail(){}},extra);
  vm.createContext(ctx);
  vm.runInContext([line('function persistableMedia('),line('function saveLibrary('),line('function saveLibraryArchive('),line('function createTvThumbnail('),line('function pumpThumbnailQueue(')].join('\n'),ctx);
  return ctx;
}

test('saved library and archive JSON never contain transient thumbnail flags',()=>{
  const busy={name:'a.mp4',path:'usb/a.mp4',thumbnailQueued:true,indexing:true,scanGeneration:'scan-1'};
  const ctx=harness({library:[busy,{name:'b.mp4',path:'videos/b.mp4'}],libraryArchive:{'usb/a.mp4':busy}});
  ctx.saveLibrary();ctx.saveLibraryArchive();
  const saved=JSON.parse(ctx.stored['beanhouse:library']);
  assert.equal(saved.length,2);
  assert.equal('thumbnailQueued' in saved[0],false);
  assert.equal('indexing' in saved[0],false);
  assert.equal(saved[0].scanGeneration,'scan-1','scan stamps must persist so a resumed scan keeps already-seen items');
  const archive=JSON.parse(ctx.stored['beanhouse:library-archive']);
  assert.equal('thumbnailQueued' in archive['usb/a.mp4'],false);
  assert.equal('indexing' in archive['usb/a.mp4'],false);
  assert.equal(busy.thumbnailQueued,true,'in-memory state is untouched by saving');
});

test('a library persisted with stale flags by an older build is queued for thumbnails again',()=>{
  const stale={name:'a.mp4',path:'videos/a.mp4',thumbnailQueued:true,indexing:true};
  const archived={name:'c.mp4',path:'usb/c.mp4',thumbnailQueued:true,indexing:true};
  const ctx=harness({library:[stale],libraryArchive:{'usb/c.mp4':archived}});
  vm.runInContext(line('library.forEach(function(item){item.source=sourceForPath(')+'\n'+line('Object.keys(libraryArchive).forEach(function(key){delete libraryArchive[key].indexing;'),ctx);
  assert.equal('thumbnailQueued' in stale,false);
  assert.equal('indexing' in stale,false);
  assert.equal('thumbnailQueued' in archived,false);
  ctx.createTvThumbnail(stale);
  assert.equal(ctx.thumbnailQueue.length,1,'createTvThumbnail enqueues the item');
});
