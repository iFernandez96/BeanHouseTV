'use strict';
// B10 (part): a photo pushed during the 5 s "Playing next" countdown wiped the
// countdown modal but left its timer armed, so the next video started under
// the opaque photo viewer. Opening the viewer now cancels the countdown.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const app=fs.readFileSync(path.join(__dirname,'..','js/app.js'),'utf8');
function block(name){
  const start=app.indexOf('\n  function '+name+'(');
  assert(start>=0,name+' must remain extractable');
  const end=app.indexOf('\n  function ',start+1);
  return app.slice(start+1,end);
}

test('opening the photo viewer cancels a pending queue advance before mounting',()=>{
  const calls=[];
  let fired=false;
  const ctx={Date,calls,photoView:{createPhotoSession(value){return{value};}},playing:false,photoSession:null,photoSessionMode:'',mixedSessionContext:null,mixedTransitioning:false,photoShownAt:0,photoLastFocus:null,
    modalRoot:{innerHTML:'<countdown>'},document:{activeElement:null,body:{}},
    queueAdvanceTimer:setTimeout(()=>{fired=true;},5),queueAdvanceInterval:null,queueAdvanceGeneration:0,playbackQueue:{current:null},
    clearTimeout,clearInterval,logEvent(){},
    cancelPendingMixedPlayback(reason){calls.push('mixed:'+reason);},stopPlayback(){},unmountPhotoSurface(){},
    mountPhotoSurface(){calls.push('mount');return{ok:true};}};
  vm.createContext(ctx);
  vm.runInContext(block('cancelQueueAdvance')+'\n'+block('openPhotoViewer'),ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.openPhotoViewer({items:[]},'push'))),{ok:true});
  assert.equal(ctx.queueAdvanceTimer,null);
  assert.equal(ctx.queueAdvanceGeneration,1,'callbacks of the old countdown are fenced off');
  return new Promise(resolve=>setTimeout(()=>{assert.equal(fired,false,'the countdown timer never fires');resolve();},20));
});

test('a source media session cancels the countdown too',()=>{
  assert(block('openSourceMediaSession').includes("cancelPendingMixedPlayback('source_session_open');\n    cancelQueueAdvance('source_session_open');"));
});
