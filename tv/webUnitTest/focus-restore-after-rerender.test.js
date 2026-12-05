'use strict';
// B8: a background re-render (storage read, scan completion, thumbnail,
// renderDirty) replaces page.innerHTML. Focus must come back to an equivalent
// control for every kind of button, not only the ones in the fixed key list.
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
function camel(attribute){return attribute.replace(/-([a-z])/g,(match,letter)=>letter.toUpperCase());}
function harness(){
  const body={name:'body'};
  const document={body,activeElement:body,nav:null,querySelector(selector){return selector==='.nav-item.active'?this.nav:null;}};
  const page={controls:[],
    contains(node){return this.controls.indexOf(node)>=0;},
    querySelectorAll(selector){
      if(selector==='button,input,select,textarea')return this.controls.slice();
      const match=/^\[data-([a-z-]+)\]$/.exec(selector);
      assert(match,'unexpected selector '+selector);
      return this.controls.filter(control=>control.dataset[camel(match[1])]!==undefined);
    }};
  const make=(dataset,disabled)=>({dataset:Object.assign({},dataset),disabled:!!disabled,focus(){document.activeElement=this;},scrollIntoView(){}});
  const ctx={Object,Array,Math,String,document,page,focusFirstCalls:0,
    focusFirst(){ctx.focusFirstCalls++;const first=page.controls.filter(control=>!control.disabled)[0];if(first)first.focus();}};
  vm.createContext(ctx);
  vm.runInContext(['focusedControl','restoreFocusedControl','pageFocusIdentity','restorePageFocus'].map(fn).join('\n'),ctx);
  const rerender=layout=>{const identity=ctx.pageFocusIdentity();page.controls=layout.map(entry=>make(entry[0],entry[1]));document.activeElement=body;ctx.restorePageFocus(identity);};
  return {ctx,document,page,make,rerender,body};
}
const homeLayout=()=>[[{route:'sources'}],[{homeClear:'continueWatching'}],[{detail:'videos/a.mp4'}],[{homeClear:'recent'}],[{remoteRecent:'remote:abc'}],[{remoteRecent:'remote:def'}]];

for(const [label,index] of [['a Home "Recent" remote card',5],['a Home rail Clear button',3]]){
  test('focus on '+label+' survives a background re-render',()=>{
    const h=harness();
    h.page.controls=homeLayout().map(entry=>h.make(entry[0]));
    const before=h.page.controls[index];
    before.focus();
    h.rerender(homeLayout());
    assert.notEqual(h.document.activeElement,h.body,'focus must not drop to <body>');
    assert.notEqual(h.document.activeElement,before,'the old node was replaced');
    assert.deepEqual(h.document.activeElement.dataset,before.dataset);
  });
}

test('every control kind the audit listed as missing is restored by identity',()=>{
  for(const key of ['remoteRecent','homeClear','libraryFacet','storageDestination','storageOperationTarget','transferRetry','transferQueue','queueCancel','directPartialDelete','queueHistoryClear','settingAudioPreset']){
    const h=harness();
    const layout=()=>[[{action:'first'}],[{[key]:'one'}],[{[key]:'two'}],[{action:'last'}]];
    h.page.controls=layout().map(entry=>h.make(entry[0]));
    h.page.controls[2].focus();
    h.rerender(layout());
    assert.equal(h.document.activeElement,h.page.controls[2],key);
  }
});

test('a control without any data attribute is restored by its position',()=>{
  const h=harness();
  const layout=()=>[[{action:'a'}],[{}],[{}]];
  h.page.controls=layout().map(entry=>h.make(entry[0]));
  h.page.controls[2].focus();
  h.rerender(layout());
  assert.equal(h.document.activeElement,h.page.controls[2]);
});

test('when the focused control is gone, focus moves to the page default instead of <body>',()=>{
  const h=harness();
  h.page.controls=[h.make({action:'a'}),h.make({remoteRecent:'remote:abc'})];
  h.page.controls[1].focus();
  h.rerender([[{action:'a'}]]);
  assert.equal(h.document.activeElement,h.page.controls[0]);
  const listed=harness();
  listed.page.controls=[listed.make({action:'a'}),listed.make({detail:'videos/gone.mp4'})];
  listed.page.controls[1].focus();
  listed.rerender([[{action:'a'}]]);
  assert.equal(listed.ctx.focusFirstCalls,1);
  assert.equal(listed.document.activeElement,listed.page.controls[0]);
});

test('an empty page hands focus to the active sidebar entry',()=>{
  const h=harness();
  h.document.nav={focus(){h.document.activeElement=this;}};
  h.page.controls=[h.make({remoteRecent:'remote:abc'})];
  h.page.controls[0].focus();
  h.rerender([]);
  assert.equal(h.document.activeElement,h.document.nav);
});

test('focus outside the page (sidebar, modal) is never pulled into the page by the new fallbacks',()=>{
  const h=harness();
  h.page.controls=[h.make({action:'a'})];
  const sidebar={dataset:{}};
  h.document.activeElement=sidebar;
  const identity=h.ctx.pageFocusIdentity();
  assert.equal(identity,null);
  assert.equal(h.ctx.restorePageFocus(identity),false);
  assert.equal(h.ctx.focusFirstCalls,0);
});

test('render captures and restores focus through the page-wide identity',()=>{
  assert(app.includes('function render(next){var preserve=!next||next===route?pageFocusIdentity():null;'));
  assert(app.includes('queueVisibleThumbnails();restorePageFocus(preserve);'));
});
