'use strict';
// C4: a direct transfer checkpointed to localStorage after every MiB (two
// synchronous writes each). Persistence is now throttled to once per 2 s while
// data flows; pause/finish/start still persist at once. Because the persisted
// offset may now trail the bytes on disk after a hard kill, resume accepts a
// partial file that is longer than its checkpoint and rewinds to the checkpoint.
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
const MIB=1024*1024;

function writeHarness(){
  let now=1000000;
  const calls={persists:0,sent:[],written:0};
  const ctx={Uint8Array,Number,String,Math,calls,route:'home',transfer:null,
    Date:{now(){return now;}},
    incoming:{id:'transfer-1',fingerprint:'f',name:'film.mkv',metaName:'film.mkv',size:64*MIB,path:'videos/.transfer-1.part',received:0,started:now,resumable:true},
    fileHandle:{writeData(data){calls.written+=data.byteLength;},flush(){}},
    pendingChunks:[],pendingBytes:0,directPartials:{},directPersistAt:0,
    cleanupDirectTransferState(){calls.persists++;},sendChannel(payload){calls.sent.push(payload);},
    abortLegacyTransfer(message){throw new Error(message);},render(){}};
  vm.createContext(ctx);
  vm.runInContext([fn('checkpointDirect'),fn('flushChunks'),fn('writeChunk')].join('\n'),ctx);
  return {ctx,calls,advance(ms){now+=ms;}};
}

test('32 MiB received within two seconds persists once but still reports every checkpoint to the sender',()=>{
  const h=writeHarness();
  for(let index=0;index<32;index++){h.ctx.writeChunk(new ArrayBuffer(MIB));h.advance(50);}
  assert.equal(h.calls.written,32*MIB);
  assert.equal(h.calls.persists,1,'only the first flush in the window writes localStorage');
  assert.equal(h.calls.sent.filter(frame=>frame.type==='receiver-checkpoint').length,32,'the wire protocol is unchanged');
  assert.equal(h.ctx.directPartials['transfer-1'].received,32*MIB,'the in-memory checkpoint stays exact');
});

test('persistence resumes after the two second window and is immediate for pause/finish',()=>{
  const h=writeHarness();
  h.ctx.writeChunk(new ArrayBuffer(MIB));
  h.advance(2000);
  h.ctx.writeChunk(new ArrayBuffer(MIB));
  assert.equal(h.calls.persists,2);
  h.advance(10);
  h.ctx.checkpointDirect();
  assert.equal(h.calls.persists,3,'an unthrottled checkpoint always persists');
});

test('a clock that jumps backwards does not suspend persistence',()=>{
  const h=writeHarness();
  h.ctx.writeChunk(new ArrayBuffer(MIB));
  h.advance(-600000);
  h.ctx.writeChunk(new ArrayBuffer(MIB));
  assert.equal(h.calls.persists,2);
});

function resumeHarness(onDiskBytes,checkpoint){
  const sent=[];
  const seeks=[];
  const ctx={String,Number,Math,Object,Date,Error,sent,seeks,
    transfer:null,incoming:null,fileHandle:null,pendingChunks:[],pendingBytes:0,directPersistAt:0,route:'home',
    directReceipts:{},mediaParity:null,storage:{usbRoots:[]},
    directPartials:{'transfer-1':{id:'transfer-1',fingerprint:'a'.repeat(64),name:'film.mkv',metaName:'film.mkv',size:10*MIB,path:'videos/.transfer-1.part',received:checkpoint,updatedAt:Date.now()}},
    safeName(name){return String(name);},transferPlan(){return{destinationRoot:'videos'};},size(value){return String(value);},
    getStorageInfo(success){success({units:[{type:'INTERNAL'}]});},matchStorageUnit(){return null;},storageUnitFree(){return 1024*MIB;},
    resolveFile(p,success){success({fileSize:onDiskBytes});},
    tizen:{filesystem:{openFile(p,mode){return{mode,seek(offset,whence){seeks.push([offset,whence]);},flush(){},close(){}};}}},
    hashFileBytesAsync(){throw new Error('not expected without a hasher');},
    uniqueMediaName(name){return name;},directPartialPath(){return'videos/.new.part';},
    removeDirectPartial(id){sent.push({type:'removed',id});},cleanupDirectTransferState(){},
    sendChannel(payload){sent.push(payload);},logEvent(){},render(){},beginLegacyFile(){}};
  vm.createContext(ctx);
  vm.runInContext([fn('checkpointDirect'),fn('beginFile')].join('\n'),ctx);
  ctx.beginFile({protocolVersion:2,transferId:'transfer-1',fingerprint:'a'.repeat(64),size:10*MIB,name:'film.mkv'});
  return ctx;
}

test('a partial longer than its checkpoint resumes from the checkpoint instead of restarting',()=>{
  const ctx=resumeHarness(5*MIB,3*MIB);
  const ready=ctx.sent.filter(frame=>frame.type==='receiver-ready')[0];
  assert(ready,'the resume is accepted');
  assert.equal(ready.offset,3*MIB);
  assert.equal(ready.resumed,true);
  assert.deepEqual(Array.from(ctx.seeks[0]),[3*MIB,'BEGIN'],'writing restarts at the checkpoint and overwrites the tail');
  assert(!ctx.sent.some(frame=>frame.type==='resume-rejected'||frame.type==='removed'));
});

test('a partial shorter than its checkpoint is still trimmed to the bytes on disk',()=>{
  const ctx=resumeHarness(2*MIB,3*MIB);
  assert.equal(ctx.sent.filter(frame=>frame.type==='receiver-ready')[0].offset,2*MIB);
});
