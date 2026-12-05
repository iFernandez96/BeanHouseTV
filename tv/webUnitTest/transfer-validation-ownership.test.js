'use strict';
// B9: returning to the app while a completed download is being hashed must not
// start a second validation, and a validation's late callbacks must never act
// on a different (newer) transfer.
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
function harness(){
  const hashes=[];
  const finished=[];
  const stored={};
  const ctx={String,Number,Math,Object,JSON,Date,hashes,finished,stored,
    transfer:null,activeTransferId:null,
    loadJson(key,fallback){return stored[key]?JSON.parse(stored[key]):fallback;},
    persistTransfer(){if(ctx.transfer)stored['beanhouse:download']=JSON.stringify(ctx.transfer);else delete stored['beanhouse:download'];},
    renderDirty(){},logEvent(){},signalStatus(){},size(value){return String(value);},
    tizen:{download:{getState(){return'COMPLETED';},setListener(){}}},
    systemDownloadListener(){return{};},
    resolveFile(virtualPath,success){success({fileSize:ctx.transfer?ctx.transfer.size:0});},
    deleteFile(){},
    hashFileAsync(virtualPath,size,progress,complete,error){hashes.push({virtualPath,progress,complete,error});},
    finishSystemTransfer(state,message,finalPath){finished.push({state,id:ctx.transfer&&ctx.transfer.id,finalPath});ctx.transfer=null;ctx.persistTransfer();}};
  vm.createContext(ctx);
  vm.runInContext(block('function validateCompletedTransfer(path){','\n  // Perf P1')+'\n'+block('function recoverSystemDownload(){','\n'),ctx);
  return ctx;
}
const download=(id,downloadId)=>({id,downloadId,name:id+'.mkv',path:'videos/'+id+'.mkv',size:100,expectedSha256:'abc',received:100});

test('hide/show during integrity verification does not start a second hash',()=>{
  const ctx=harness();
  ctx.transfer=download('t1',7);
  ctx.validateCompletedTransfer('videos/t1.mkv');
  assert.equal(ctx.hashes.length,1);
  assert.equal(ctx.transfer.phase,'Verifying integrity');
  ctx.recoverSystemDownload();
  ctx.recoverSystemDownload();
  assert.equal(ctx.hashes.length,1,'the running verification is left alone');
  ctx.hashes[0].complete('abc');
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.finished)),[{state:'complete',id:'t1',finalPath:'videos/t1.mkv'}]);
});

test('a cold start with a persisted verifying download still validates it',()=>{
  const ctx=harness();
  ctx.stored['beanhouse:download']=JSON.stringify(Object.assign(download('t1',7),{phase:'Verifying integrity'}));
  ctx.recoverSystemDownload();
  assert.equal(ctx.hashes.length,1);
});

test('late callbacks of an old validation never touch a newer transfer',()=>{
  const ctx=harness();
  ctx.transfer=download('t1',7);
  ctx.validateCompletedTransfer('videos/t1.mkv');
  const stale=ctx.hashes[0];
  ctx.transfer=Object.assign(download('t2',8),{phase:'Downloading',received:5});
  stale.progress(50,100);
  assert.equal(ctx.transfer.received,5,'progress of the old hash does not overwrite the new transfer');
  stale.complete('abc');
  stale.error(new Error('late'));
  assert.equal(ctx.finished.length,0,'the new transfer is not finished with the old path');
  assert.equal(ctx.transfer.id,'t2');
});

test('callbacks after the transfer was cleared do not throw',()=>{
  const ctx=harness();
  ctx.transfer=download('t1',7);
  ctx.validateCompletedTransfer('videos/t1.mkv');
  ctx.transfer=null;
  assert.doesNotThrow(()=>{ctx.hashes[0].progress(10,100);ctx.hashes[0].complete('abc');ctx.hashes[0].error(new Error('x'));});
});
