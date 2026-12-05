'use strict';
// B6: the failure dialog must use the real recovery plan (it was gated on the
// always-undefined window.mediaParity) and "Prepare again" must target the
// original source of a prepared item, not the 'prepared' pseudo-source.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const app=fs.readFileSync(path.join(__dirname,'..','js/app.js'),'utf8');
const mediaParity=require('../js/media-parity.js');
function line(prefix){
  const start=app.indexOf('\n  '+prefix);
  assert(start>=0,prefix+' must remain extractable');
  return app.slice(start+1,app.indexOf('\n',start+1));
}
function harness(failedItem,sourceDevices){
  const buttons=[];
  const calls=[];
  const actions={firstChild:null,insertBefore(node){buttons.push(node);},appendChild(node){buttons.push(node);}};
  const ctx={
    String,Number,Object,encodeURIComponent,calls,buttons,
    mediaParity,playerItem:failedItem,playbackQueue:{current:null},remoteSourceId:null,preparation:null,
    sourceDevicesById:sourceDevices||{},remoteSources:[],sourceToken:'key',
    mediaIdentity(){return'remote:k';},
    failPlayback(){},
    modalRoot:{innerHTML:'<dialog>',querySelector(selector){
      if(selector==='.modal-actions')return actions;
      const found=buttons.filter(button=>button.dataset.playbackRecovery==='prepare')[0];
      return selector==='[data-playback-recovery="prepare"]'&&found?found:null;}},
    document:{createElement(){return{dataset:{},focused:false,focus(){this.focused=true;}};}},
    phoneMediaUrl(source,sourcePath){return'http://phone/source/media?doc='+encodeURIComponent(sourcePath);},
    desktopUrl(suffix){return'http://desktop'+suffix;},
    startPreparation(entry,item,intent,retry){calls.push({entry,item,intent,retry,remoteSourceId:ctx.remoteSourceId});ctx.preparation={};},
    persistPreparation(){},render(){},focusFirst(){},runNetworkDiagnostic(){},logEvent(){}
  };
  vm.createContext(ctx);
  vm.runInContext(line('function preparationOrigin(')+'\n'+line('var failPlaybackBase=failPlayback;')+'\n'+line('failPlayback=function(error){'),ctx);
  ctx.failPlayback(new Error('decode'));
  return ctx;
}
const prepareButton=ctx=>ctx.buttons.filter(button=>button.dataset.playbackRecovery==='prepare')[0];

test('app.js consults the IIFE-local mediaParity, not window.mediaParity',()=>{
  assert(!app.includes('window.mediaParity'));
  assert(app.includes('(mediaParity&&mediaParity.playbackRecoveryPlan)?mediaParity.playbackRecoveryPlan(failedItem)'));
});

test('an unprepared remote failure offers and focuses "Prepare for TV" with its own source details',()=>{
  const item={name:'a.mkv',remoteUrl:'http://desktop/media?x',sourceId:'pc-1',sourcePath:'films/a.mkv',size:10,modified:20};
  const ctx=harness(item);
  const button=prepareButton(ctx);
  assert.equal(button.textContent,'Prepare for TV');
  assert.equal(button.focused,true);
  button.onclick();
  assert.equal(ctx.calls.length,1);
  assert.equal(ctx.calls[0].remoteSourceId,'pc-1');
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.calls[0].entry)),{path:'films/a.mkv',size:10,modified:20});
  assert.equal(ctx.calls[0].item,item);
  assert.equal(ctx.calls[0].retry,false);
});

test('a prepared item offers "Prepare again" against the original source',()=>{
  const item={name:'a.mkv',remoteUrl:'http://desktop/prepared/x',sourceId:'prepared',sourcePath:'prep-v1-abc',preparationKey:'prep-v1-abc',
    preparationSource:'phone-1',preparationPath:'content://films/a.mkv',preparationInputSize:999,preparationModified:55,size:400,position:61000};
  const ctx=harness(item,{'phone-1':{id:'phone-1',type:'phone'}});
  const button=prepareButton(ctx);
  assert.equal(button.textContent,'Prepare again');
  button.onclick();
  const call=ctx.calls[0];
  assert.equal(call.remoteSourceId,'phone-1');
  assert.deepEqual(JSON.parse(JSON.stringify(call.entry)),{path:'content://films/a.mkv',size:999,modified:55});
  assert.equal(call.item.sourceId,'phone-1');
  assert.equal(call.item.sourcePath,'content://films/a.mkv');
  assert.equal(call.item.remoteUrl,'http://phone/source/media?doc='+encodeURIComponent('content://films/a.mkv'));
  assert.equal(call.retry,true);
  assert.equal(ctx.preparation.resumePosition,61000,'the reached position carries over to the re-prepared copy');
});

test('a prepared item without recorded origin does not offer a prepare action',()=>{
  const item={name:'a.mkv',remoteUrl:'http://desktop/prepared/x',sourceId:'prepared',sourcePath:'prep-v1-abc',preparationKey:'prep-v1-abc'};
  const ctx=harness(item);
  assert.equal(prepareButton(ctx),undefined);
  assert.equal(ctx.buttons.length,1,'Network health is still offered');
});
