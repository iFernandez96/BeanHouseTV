'use strict';
// B7: automatic playback (after a finished transfer or a finished "Prepare for
// TV" job) must never open AVPlay on top of a running video or the photo viewer.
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
function harness(state){
  const calls=[];
  const ctx={calls,playing:!!state.playing,
    localStorage:{getItem(key){return key==='beanhouse:autoplay'?state.autoplay:null;}},
    photoViewerActive(){return !!state.photo;},playMedia(item){calls.push('play:'+item.name);},
    showToast(message){calls.push('toast:'+message);},logEvent(){}};
  vm.createContext(ctx);
  vm.runInContext(fn('autoPlaybackBlocked')+'\n'+fn('autoplaySaved'),ctx);
  return ctx;
}
const saved={name:'new.mp4',path:'videos/new.mp4'};

test('autoplay starts the saved video when nothing is on screen',()=>{
  const ctx=harness({autoplay:'true'});
  assert.equal(ctx.autoplaySaved(saved,false),true);
  assert.deepEqual(Array.from(ctx.calls),['play:new.mp4']);
});

test('autoplay never interrupts a playing video; it announces the save instead',()=>{
  const ctx=harness({autoplay:'true',playing:true});
  assert.equal(ctx.autoplaySaved(saved,false),false);
  assert.deepEqual(Array.from(ctx.calls),['toast:new.mp4 saved to Library']);
});

test('autoplay never opens under the photo viewer and can stay quiet when a toast was already shown',()=>{
  const ctx=harness({autoplay:'true',photo:true});
  assert.equal(ctx.autoplaySaved(saved,true),false);
  assert.equal(ctx.calls.length,0);
});

test('autoplay off does nothing',()=>{
  const ctx=harness({autoplay:null});
  assert.equal(ctx.autoplaySaved(saved,false),false);
  assert.equal(ctx.calls.length,0);
});

test('every automatic start goes through the guard',()=>{
  assert(!/beanhouse:autoplay'\)==='true'\)playMedia\(/.test(app),'direct-transfer autoplay must not call playMedia directly');
  assert(!app.includes('setTimeout(function(){playMedia(savedItem);},250)'),'download autoplay must not call playMedia directly');
  assert(app.includes('setTimeout(function(){autoplaySaved(savedItem,true);},250)'));
  assert(app.includes('setTimeout(startNextTransfer,0);autoplaySaved(saved,false);}'));
  assert(app.includes("if(preparationAutoHandoff&&(preparation.intent||'play')==='play'&&autoPlaybackBlocked()){preparationAutoHandoff=false;"),'prepared handoff must not start over a running session');
});
