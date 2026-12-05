'use strict';
// C1: every finished thumbnail used to serialize the whole library and rebuild
// the page (up to 48 times on a first Library visit). Saves and renders are now
// coalesced into one per 2 s window, flushed early for the open details page
// and when the app is hidden or exits.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const app=fs.readFileSync(path.join(__dirname,'..','js/app.js'),'utf8');
function block(startToken,endToken){
  const start=app.indexOf(startToken);
  const end=app.indexOf(endToken,start);
  assert(start>=0&&end>start,startToken+' must remain extractable');
  return app.slice(start,end);
}
function harness(route,detailPath){
  const timers=[];
  const calls={saves:0,renders:[]};
  const ctx={Number,calls,timers,route,detailPath:detailPath||null,thumbnailQueue:[],thumbnailBusy:false,
    saveLibrary(){calls.saves++;},render(target){calls.renders.push(target);},
    setTimeout(callback,delay){timers.push({callback,delay,cleared:false});return timers.length;},
    clearTimeout(id){if(timers[id-1])timers[id-1].cleared=true;},
    resolveFile(p,success){success({toURI(){return'file:///'+p;}});},
    scanContent(uri,done){done();},findContent(filter,done){done([{duration:1000,width:1920,height:1080}]);},
    createContentThumbnail(content,done){done('file:///thumbs/x.jpg');},
    tizen:{AttributeFilter:function(){},filesystem:{toURI(value){return value;}}}};
  vm.createContext(ctx);
  vm.runInContext(block('  var thumbnailFlushTimer=null','\n  function signalStatusFor('),ctx);
  const runTimers=delay=>timers.filter(timer=>!timer.cleared&&!timer.done&&timer.delay===delay).forEach(timer=>{timer.done=true;timer.callback();});
  return {ctx,calls,timers,runTimers};
}
const items=count=>Array.from({length:count},(unused,index)=>({name:index+'.mp4',path:'videos/'+index+'.mp4'}));

test('48 thumbnails on the Library page cause one save and one render, not 48',()=>{
  const h=harness('library');
  const list=items(48);
  list.forEach(item=>h.ctx.createTvThumbnail(item));
  for(let round=0;round<60;round++)h.runTimers(40);
  assert(list.every(item=>item.thumbnail&&item.indexed),'every thumbnail was produced');
  assert.equal(h.calls.saves,0,'nothing is written while the batch window is open');
  assert.equal(h.calls.renders.length,0);
  h.runTimers(2000);
  assert.equal(h.calls.saves,1);
  assert.deepEqual(h.calls.renders,['library']);
});

test('the open details page is refreshed immediately for its own item',()=>{
  const h=harness('details','videos/0.mp4');
  h.ctx.createTvThumbnail(items(1)[0]);
  assert.equal(h.calls.saves,1);
  assert.deepEqual(h.calls.renders,['details']);
  h.runTimers(2000);
  assert.equal(h.calls.saves,1,'the already-flushed timer does nothing more');
});

test('a failed thumbnail is saved in the batch and repaints only its own details page',()=>{
  const h=harness('library');
  h.ctx.findContent=(filter,done)=>done([]);
  const item=items(1)[0];
  h.ctx.createTvThumbnail(item);
  assert.equal(item.thumbnailFailed,true);
  h.runTimers(2000);
  assert.equal(h.calls.saves,1);
  assert.equal(h.calls.renders.length,0);
});

test('hiding or exiting flushes the pending save without rendering',()=>{
  const h=harness('library');
  h.ctx.createTvThumbnail(items(1)[0]);
  assert.equal(h.ctx.flushThumbnailWork(true),true);
  assert.equal(h.calls.saves,1);
  assert.equal(h.calls.renders.length,0);
  assert.equal(h.ctx.flushThumbnailWork(true),false,'nothing pending afterwards');
  assert(app.includes("function lifecycleCheckpoint(reason){cancelQueueAdvance(reason);clearPreparationPoll();flushThumbnailWork(true);"));
  assert(app.includes("if(document.hidden){cancelQueueAdvance('background');flushThumbnailWork(true);}"));
});

test('the thumbnail pipeline no longer saves or renders per item',()=>{
  const pipeline=block('  function processTvThumbnail(item){','\n  function signalStatusFor(');
  assert(!pipeline.includes('saveLibrary()'));
  assert(!pipeline.includes('render('));
});
