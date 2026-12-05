'use strict';
// B2: closing the peer (signalling socket dropped, sender departed, endpoint
// changed) must release an in-flight direct transfer. closePeer detaches the
// data channel's onclose/onerror handlers, so it has to do the cleanup itself.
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
function harness(incoming){
  const calls=[];
  const channel={readyState:'open',closed:false,onclose(){calls.push('onclose-handler');},onerror(){},close(){this.closed=true;}};
  const ctx={
    String,Number,Math,Object,JSON,Date,calls,
    channel,pc:{close(){calls.push('pc.close');}},activeSignalSenderId:'sender-1',ws:null,route:'transfers',
    incoming,fileHandle:{flush(){},close(){calls.push('file.close');}},transfer:{id:incoming.id,name:incoming.name},
    pendingChunks:[],pendingBytes:0,directPartials:{},
    flushChunks(){},checkpointDirect(){calls.push('checkpoint');},persistDirectState(){},
    removePartialFile(p,done){calls.push('remove:'+p);done();},addTransferHistory(name,state){calls.push('history:'+state);},
    sendChannel(payload){calls.push('send:'+payload.type);},startNextTransfer(){calls.push('next');},
    renderDirty(){},render(){},status(){},logEvent(){},setTimeout(callback){callback();return 1;}
  };
  vm.createContext(ctx);
  vm.runInContext(['recoverPeerTransport','closePeer','pauseDirectTransfer','abortLegacyTransfer'].map(fn).join('\n'),ctx);
  return {ctx,channel};
}

test('signal loss during a resumable direct transfer checkpoints and frees the transfer slot',()=>{
  const {ctx,channel}=harness({id:'t1',name:'film.mkv',resumable:true,received:10,size:100,path:'videos/.t1.part'});
  assert.equal(ctx.closePeer(null,'signal disconnected'),true);
  assert.equal(ctx.transfer,null);
  assert.equal(ctx.incoming,null);
  assert.equal(ctx.fileHandle,null);
  assert(ctx.calls.includes('checkpoint'),'the partial is checkpointed for resume');
  assert(ctx.calls.includes('next'),'queued downloads are started again');
  assert(!ctx.calls.some(call=>call.indexOf('remove:')===0),'a resumable partial is kept');
  assert.equal(channel.closed,true);
  assert.equal(ctx.channel,null);
});

test('sender departure during a legacy direct transfer aborts it and removes the partial file',()=>{
  const {ctx}=harness({id:'',name:'clip.mp4',resumable:false,received:10,size:100,path:'videos/clip.mp4'});
  assert.equal(ctx.closePeer('sender-1','sender departed'),true);
  assert.equal(ctx.transfer,null);
  assert.equal(ctx.incoming,null);
  assert(ctx.calls.includes('remove:videos/clip.mp4'));
  assert(ctx.calls.includes('history:Failed'));
  assert(ctx.calls.includes('next'));
});

test('a departure of some other sender leaves the active transfer alone',()=>{
  const {ctx}=harness({id:'t1',name:'film.mkv',resumable:true,received:10,size:100,path:'videos/.t1.part'});
  assert.equal(ctx.closePeer('sender-2','sender departed'),false);
  assert.notEqual(ctx.transfer,null);
  assert.notEqual(ctx.incoming,null);
});

test('channel close still recovers through recoverPeerTransport exactly once',()=>{
  const {ctx}=harness({id:'t1',name:'film.mkv',resumable:true,received:10,size:100,path:'videos/.t1.part'});
  ctx.recoverPeerTransport('sender-1','data channel closed');
  assert.equal(ctx.transfer,null);
  assert.equal(ctx.calls.filter(call=>call==='checkpoint').length,1);
});
