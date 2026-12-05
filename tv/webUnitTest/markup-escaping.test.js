'use strict';
// A1: network-supplied strings (source ids, entry sizes, file extensions) must
// never reach page markup unescaped. Renders the real view templates in a vm.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const app=fs.readFileSync(path.join(__dirname,'..','js/app.js'),'utf8');
const HOSTILE='"><img src=x onerror=alert(1)>';

function fn(name){
  const start=app.indexOf('\n  function '+name+'(');
  assert(start>=0,name+' must remain extractable');
  return app.slice(start+1,app.indexOf('\n',start+1));
}
function view(name,next){
  const start=app.indexOf('\n    '+name+':function(){');
  const end=app.indexOf('\n    '+next+':function(){',start);
  assert(start>=0&&end>start,name+' view must remain extractable');
  return '('+app.slice(start,end).trim().replace(/^[a-z]+:/,'').replace(/,$/,'')+')';
}
function context(extra){
  const ctx=Object.assign({String,Number,Math,Object,Array,JSON,isFinite},extra);
  vm.createContext(ctx);
  vm.runInContext([fn('escapeHtml'),fn('mediaExt'),fn('size')].join('\n'),ctx);
  return ctx;
}
function assertInert(markup){
  assert(!/<img\s+src=x/i.test(markup),'raw hostile tag must not appear in markup');
  // every attribute value must stay closed: no attribute may contain a raw quote followed by >
  assert(!markup.includes('"">'),'hostile value must not close an attribute early');
  assert(markup.includes('&quot;&gt;&lt;img'),'hostile value must be present in escaped form');
}

test('Sources device grid escapes a hostile source id',()=>{
  const ctx=context({remoteLoading:false,sourceError:'',remoteSourceId:null,remoteSources:[{id:HOSTILE,name:HOSTILE,type:'phone',online:true}]});
  const markup=vm.runInContext(view('sources','transfers'),ctx)();
  assertInert(markup);
  assert(markup.includes('data-source="&quot;&gt;&lt;img src=x onerror=alert(1)&gt;"'));
});

test('Sources folder listing coerces a hostile size and escapes a hostile extension',()=>{
  const ctx=context({remoteLoading:false,sourceError:'',remoteSourceId:'phone-1',remoteSources:[],remotePath:'',remoteParent:null,sourceView:null,remoteFilter:'all',remoteSort:'name',
    remoteEntries:[{type:'video',url:'http://h/a',name:'movie.'+HOSTILE,size:HOSTILE},{type:'video',url:'http://h/b',name:'b.mkv',size:'12'}]});
  const markup=vm.runInContext(view('sources','transfers'),ctx)();
  assertInert(markup);
  assert(markup.includes('data-stream-size="0"'),'non-numeric size renders as 0');
  assert(markup.includes('data-stream-size="12"'),'numeric string size is coerced');
});

test('Home cards escape a hostile extension from a remote recent name',()=>{
  const record={mediaKey:'k',lastPlayed:5,position:0};
  const ctx=context({library:[],remoteRecents:[record],homeRails:null,homeRailClears:{},transfer:null,storage:{free:'1 GB'},
    remoteRecentAvailability(){return{};},mediaAvailability(){return{};},homeEntryAvailable(){return true;},
    mediaFromRemoteRecent(){return{name:'clip.'+HOSTILE,size:1};},timeLabel(){return'0:00';},homeAmbientMarkup(){return'';}});
  const markup=vm.runInContext(view('home','library'),ctx)();
  assertInert(markup);
});

test('card templates no longer interpolate raw network values',()=>{
  assert(!app.includes("data-source=\"'+source.id+'\""));
  assert(!app.includes("data-stream-size=\"'+item.size+'\""));
  assert(!/<small>'\+mediaExt\(item\)/.test(app),'extension is escaped in every card');
  assert(!/'Photo':mediaExt\(item\)\)/.test(app));
});
