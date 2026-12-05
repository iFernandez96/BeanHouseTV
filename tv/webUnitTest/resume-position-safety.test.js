'use strict';
// B4: a remote playback failure must keep the position reached so Retry resumes.
// B5: Home / power-off / exit while AVPlay is still preparing must not overwrite
// the saved resume position with the pre-seek value (0).
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const app=fs.readFileSync(path.join(__dirname,'..','js/app.js'),'utf8');
function fn(name){
  const start=app.indexOf('\n  function '+name+'(');
  assert(start>=0,name+' must remain extractable');
  return app.slice(start+1,app.indexOf('\n',start+1));
}
function harness(options){
  const saves=[];
  const settings=Object.assign({},options.settings);
  const item={name:'film.mkv',remoteUrl:'http://h/film.mkv',position:options.saved};
  const ctx={
    String,Number,Object,JSON,saves,item,
    playing:true,playerItem:item,playbackStage:options.stage,playerContext:{route:'sources'},playbackQueue:{current:null},
    playbackId:'a1',lastFocus:null,incoming:null,playerSuspended:false,playerSuspendResume:false,
    localStorage:{getItem(key){return key in settings?settings[key]:null;}},
    webapis:{avplay:{getCurrentTime(){return options.current;},getState(){return'PLAYING';},suspend(){},pause(){}}},
    savePlayerPosition(){saves.push(item.position);},
    playbackPosition(){return options.current;},classifyPlaybackFailure(){return'network';},playbackErrorMessage(){return'failed';},
    mediaIdentity(){return'remote:k';},finishBufferSpan(){},playbackLog(){},playbackWarn(){},clearSubtitleCue(){},
    cleanupFailedPlayback(){ctx.playing=false;ctx.playerItem=null;},restorePlayerContext(){return null;},showQueueUnavailable(){},
    escapeHtml(value){return String(value);},closeModal(){},playMedia(){},
    modalRoot:{innerHTML:'',querySelector(){return{focus(){}};}},
    cancelQueueAdvance(){},clearPreparationPoll(){},flushThumbnailWork(){},pauseDirectTransfer(){},persistTransfer(){},persistTransferQueue(){},persistPlaybackQueue(){},persistNetworkDiagnostic(){},persistLogQueue(){}
  };
  vm.createContext(ctx);
  vm.runInContext(['resumePositionReadable','failPlayback','lifecycleCheckpoint','suspendPlaybackForBackground'].map(fn).join('\n'),ctx);
  return ctx;
}

test('a failure while playing saves the reached position before cleanup',()=>{
  const ctx=harness({stage:'buffering',current:2400000,saved:0});
  ctx.failPlayback(new Error('stall'));
  assert.equal(ctx.item.position,2400000);
  assert.deepEqual(Array.from(ctx.saves),[2400000]);
});

test('a failure during prepare keeps the previously saved position',()=>{
  const ctx=harness({stage:'prepare',current:0,saved:3000000});
  ctx.failPlayback(new Error('prepare timeout'));
  assert.equal(ctx.item.position,3000000);
  assert.equal(ctx.saves.length,0);
});

test('a failure does not record a position when resume is switched off',()=>{
  const ctx=harness({stage:'playing',current:2400000,saved:0,settings:{'beanhouse:resume':'false'}});
  ctx.failPlayback(new Error('stall'));
  assert.equal(ctx.saves.length,0);
});

for(const stage of ['request','open','prepare','prepared']){
  test('lifecycle checkpoint and background suspend during "'+stage+'" leave the resume point alone',()=>{
    const ctx=harness({stage,current:0,saved:3000000});
    ctx.lifecycleCheckpoint('background');
    ctx.suspendPlaybackForBackground();
    assert.equal(ctx.item.position,3000000);
    assert.equal(ctx.saves.length,0);
  });
}

test('lifecycle checkpoint and background suspend save a real position while playing',()=>{
  const ctx=harness({stage:'playing',current:61000,saved:0});
  ctx.lifecycleCheckpoint('app_exit');
  assert.equal(ctx.item.position,61000);
  ctx.suspendPlaybackForBackground();
  assert.deepEqual(Array.from(ctx.saves),[61000,61000]);
});

test('positions in the first five seconds are not recorded, matching stopPlayback',()=>{
  const ctx=harness({stage:'playing',current:1200,saved:3000000});
  ctx.lifecycleCheckpoint('background');
  ctx.suspendPlaybackForBackground();
  assert.equal(ctx.item.position,3000000);
});

test('lifecycle checkpoint honours the resume setting',()=>{
  const ctx=harness({stage:'playing',current:61000,saved:0,settings:{'beanhouse:resume':'false'}});
  ctx.lifecycleCheckpoint('app_exit');
  assert.equal(ctx.saves.length,0);
});
