'use strict';
// B12: fetchWithTimeout used to stop protecting once headers arrived, so a
// sender that went to sleep mid-body left Sources/Devices spinning forever.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const app=fs.readFileSync(path.join(__dirname,'..','js/app.js'),'utf8');
const start=app.indexOf('\n  function fetchWithTimeout(');
const source=app.slice(start+1,app.indexOf('\n',start+1));

function harness(response,withAbort){
  const timers=[];
  let aborts=0;
  const context={Promise,Object,Math,Number,Error,window:{},
    fetch(){return Promise.resolve(response);},
    setTimeout(callback,delay){timers.push({callback,delay,cleared:false});return timers.length;},
    clearTimeout(id){if(timers[id-1])timers[id-1].cleared=true;}};
  if(withAbort)context.window.AbortController=function AbortController(){this.signal={};this.abort=()=>{aborts+=1;};};
  vm.createContext(context);
  vm.runInContext(source+'\nthis.run=fetchWithTimeout;',context);
  return {context,timers,aborts:()=>aborts};
}

for(const withAbort of [true,false]){
  test('a body that never arrives rejects with a timeout '+(withAbort?'and aborts the request':'without AbortController'),async()=>{
    const h=harness({ok:true,status:200,json(){return new Promise(()=>{});},text(){return new Promise(()=>{});}},withAbort);
    const response=await h.context.run('/catalog',{},12000,'Source browse');
    assert.equal(response.ok,true);
    assert.equal(h.timers[0].cleared,true,'the header timer is cleared once headers arrive');
    const pending=response.json();
    const bodyTimer=h.timers[h.timers.length-1];
    assert.equal(bodyTimer.delay,12000);
    assert.equal(bodyTimer.cleared,false);
    bodyTimer.callback();
    await assert.rejects(pending,error=>error.name==='RequestTimeoutError'&&error.code==='REQUEST_TIMEOUT'&&/Source browse timed out after 12 seconds/.test(error.message));
    assert.equal(h.aborts(),withAbort?1:0);
  });
}

test('a body that arrives resolves normally and disarms its timer',async()=>{
  const h=harness({ok:true,status:200,json(){return Promise.resolve({entries:[1]});},text(){return Promise.resolve('hello');}},true);
  const response=await h.context.run('/catalog',{},12000,'Source browse');
  assert.deepEqual(await response.json(),{entries:[1]});
  assert.equal(h.timers[h.timers.length-1].cleared,true);
  h.timers[h.timers.length-1].callback();
  assert.equal(h.aborts(),0,'a late timer after completion must not abort anything');
  assert.equal(await response.text(),'hello');
});

test('a body parse failure is passed through unchanged',async()=>{
  const failure=new SyntaxError('bad json');
  const h=harness({ok:true,status:200,json(){return Promise.reject(failure);}},true);
  const response=await h.context.run('/catalog',{},12000,'Source browse');
  await assert.rejects(response.json(),error=>error===failure);
});

test('callers that never read the body arm no extra timer',async()=>{
  const h=harness({ok:true,status:204,json(){return Promise.resolve(null);}},true);
  await h.context.run('/api/logs',{method:'POST'},15000,'Diagnostic upload');
  assert.equal(h.timers.length,1);
  assert.equal(h.timers[0].cleared,true);
});
