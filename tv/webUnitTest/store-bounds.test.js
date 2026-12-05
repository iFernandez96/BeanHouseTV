'use strict';
// B13: the known-source-device registry and the corrupt-value quarantine grew
// without bound (the registry can be flooded over the open signalling socket).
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
const DAY=24*60*60*1000;

function deviceHarness(devices){
  const stored={};
  const ctx={Object,Number,String,JSON,Date,Array,stored,sourceDevicesById:devices,deviceSources:[],remoteSources:[],
    route:'home',remoteSourceId:null,remoteLoading:false,sourceError:'',sourceRequestId:0,
    plainObject(value){return !!value&&typeof value==='object'&&!Array.isArray(value);},
    safeStoreJson(key,value){stored[key]=JSON.stringify(value);return true;},
    logEvent(){},render(){},renderDirty(){},loadSourcePath(){},focusFirst(){}};
  vm.createContext(ctx);
  vm.runInContext(['sourceDeviceList','prunedSourceDevices','sourceSeenStamp','persistSourceDevices','mergeSourceDeviceState','mergeSourceDevices','acceptSourceDeviceSnapshot','updateSourceDevice'].map(fn).join('\n'),ctx);
  return ctx;
}

test('offline devices not seen for 30 days are dropped; recent and online ones are kept',()=>{
  const now=Date.now();
  const ctx=deviceHarness({});
  const kept=ctx.prunedSourceDevices({
    old:{id:'old',online:false,lastSeenAt:now-31*DAY},
    recent:{id:'recent',online:false,lastSeenAt:now-29*DAY},
    live:{id:'live',online:true,lastSeenAt:now-40*DAY},
    unstamped:{id:'unstamped',online:false}
  },now,24);
  assert.deepEqual(Object.keys(kept).sort(),['live','recent','unstamped']);
});

test('the registry is capped at 24, preferring online then most recently seen devices',()=>{
  const now=Date.now(),map={};
  for(let index=0;index<60;index++)map['flood-'+index]={id:'flood-'+index,online:false,lastSeenAt:now-index*1000};
  map.phone={id:'phone',online:true,lastSeenAt:now-5*DAY};
  const ctx=deviceHarness({});
  const kept=ctx.prunedSourceDevices(map,now,24);
  assert.equal(Object.keys(kept).length,24);
  assert(kept.phone,'an online device is never evicted by offline entries');
  assert(kept['flood-0']&&!kept['flood-59'],'the newest offline entries win');
});

test('advertisements stamp lastSeenAt and the persisted registry stays bounded',()=>{
  const ctx=deviceHarness({});
  for(let index=0;index<40;index++)ctx.updateSourceDevice({id:'spam-'+index,name:'x',online:true});
  const saved=JSON.parse(ctx.stored['beanhouse:source-devices']);
  assert.equal(Object.keys(saved).length,24);
  assert(Object.keys(saved).every(id=>saved[id].lastSeenAt>0));
});

test('the seen stamp is refreshed at most once a day so identical advertisements stay quiet',()=>{
  const now=Date.now();
  const ctx=deviceHarness({phone:{id:'phone',name:'Phone',online:true,lastSeenAt:now-2*DAY}});
  ctx.updateSourceDevice({id:'phone',name:'Phone',online:true});
  const first=ctx.sourceDevicesById.phone.lastSeenAt;
  assert(first>=now,'a stale stamp is refreshed');
  assert(ctx.stored['beanhouse:source-devices'],'the refreshed stamp is persisted');
  delete ctx.stored['beanhouse:source-devices'];
  ctx.updateSourceDevice({id:'phone',name:'Phone',online:true});
  assert.equal(ctx.sourceDevicesById.phone.lastSeenAt,first);
  assert.equal(ctx.stored['beanhouse:source-devices'],undefined,'no rewrite for an identical advertisement');
});

test('boot stamps legacy entries and prunes before the first save',()=>{
  assert(app.includes("sourceDevicesById[id].online=false;if(!(Number(sourceDevicesById[id].lastSeenAt)>0))sourceDevicesById[id].lastSeenAt=Date.now();});\n  sourceDevicesById=prunedSourceDevices(sourceDevicesById,Date.now(),24);"));
});

function quarantineHarness(initial){
  const store=Object.assign({},initial);
  const localStorage={get length(){return Object.keys(store).length;},key(index){return Object.keys(store)[index]||null;},
    getItem(key){return key in store?store[key]:null;},setItem(key,value){store[key]=String(value);},removeItem(key){delete store[key];}};
  const ctx={localStorage,Date,String,JSON,window:{},loadJsonCorruptQueue:[],
    safeStoreText(key,value){localStorage.setItem(key,value);return true;},safeRemoveStored(key){localStorage.removeItem(key);return true;},logEvent(){}};
  vm.createContext(ctx);
  vm.runInContext(fn('quarantineCorruptStorage')+'\n'+fn('loadJson'),ctx);
  return {ctx,store};
}

test('only one quarantine copy is kept per key, and other keys are untouched',()=>{
  const {ctx,store}=quarantineHarness({'beanhouse:library':'{broken','beanhouse:library:corrupt-1':'old1','beanhouse:library:corrupt-2':'old2','beanhouse:queue:corrupt-3':'other','beanhouse:library-archive':'{}'});
  assert.deepEqual(ctx.loadJson('beanhouse:library',[]),[]);
  const copies=Object.keys(store).filter(key=>key.indexOf('beanhouse:library:corrupt-')===0);
  assert.equal(copies.length,1);
  assert.equal(store[copies[0]],'{broken');
  assert.equal(store['beanhouse:queue:corrupt-3'],'other');
  assert.equal(store['beanhouse:library-archive'],'{}');
  assert.equal('beanhouse:library' in store,false);
});

test('a quarantined value is capped at 64 KiB',()=>{
  const {ctx,store}=quarantineHarness({'beanhouse:library':'{'+'x'.repeat(300000)});
  ctx.loadJson('beanhouse:library',[]);
  const copy=Object.keys(store).filter(key=>key.indexOf('beanhouse:library:corrupt-')===0)[0];
  assert.equal(store[copy].length,65536);
});
