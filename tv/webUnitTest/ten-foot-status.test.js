'use strict';
// Ten-foot UX: the header pill is honest about the connection, and empty or
// first-run screens say what to do next in plain words.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const parity=require('../js/product-parity.js');
const app=fs.readFileSync(require.resolve('../js/app.js'),'utf8');
const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
const css=fs.readFileSync(require.resolve('../css/app.css'),'utf8');

test('with no connection saved the pill says "Not set up", never "Connecting"',()=>{
  ['Sender setup required','Connecting receiver…','Receiver ready','Sender connected',''].forEach(raw=>{
    assert.deepEqual(parity.receiverPillState(raw,false),{display:'Not set up',tone:'setup'},raw);
  });
});

test('a configured TV reports online, waiting and offline with distinct tones',()=>{
  ['Receiver ready','Sender found','Sender connected'].forEach(raw=>assert.deepEqual(parity.receiverPillState(raw,true),{display:'Online',tone:'online'},raw));
  ['Connecting receiver…','Receiver reconnecting…','Could not open direct route','',null].forEach(raw=>assert.deepEqual(parity.receiverPillState(raw,true),{display:'Connecting…',tone:'waiting'},String(raw)));
  assert.deepEqual(parity.receiverPillState('Sender service offline',true),{display:'Offline',tone:'offline'});
});

test('status() applies the pill state: text plus exactly one tone class',()=>{
  const start=app.indexOf('function status(label){');
  const source=app.slice(start,app.indexOf('\n',start));
  const run=(raw,configured)=>{
    const classes=new Set(['waiting']);
    const label={textContent:''};
    const context={String,productParity:parity,connectionConfigured:()=>configured,logEvent(){},
      receiverPill:{querySelector:()=>label,classList:{toggle(name,on){if(on)classes.add(name);else classes.delete(name);}}}};
    vm.createContext(context);
    vm.runInContext(source+'\nstatus('+JSON.stringify(raw)+');',context);
    return{text:label.textContent,classes:Array.from(classes).sort()};
  };
  assert.deepEqual(run('Sender setup required',false),{text:'Not set up',classes:['setup']});
  assert.deepEqual(run('Receiver reconnecting…',true),{text:'Connecting…',classes:['waiting']});
  assert.deepEqual(run('Receiver ready',true),{text:'Online',classes:[]});
  assert.deepEqual(run('Sender service offline',true),{text:'Offline',classes:['offline']});
});

test('the pill starts in the waiting tone and only "Online" keeps the green dot',()=>{
  assert(html.includes('<div id="receiver-pill" class="receiver-pill waiting" role="status" aria-live="polite"><span></span><b>Connecting…</b></div>'));
  assert(css.includes('.receiver-pill.waiting span{background:#efc36d'));
  assert(css.includes('.receiver-pill.setup span{background:transparent;border:2px solid #efc36d'));
  assert(css.includes('.receiver-pill.offline span{background:#d66f58'));
});

test('browser fetch exceptions never reach the screen',()=>{
  const typeError=new TypeError('Failed to fetch');
  const timeout=Object.assign(new Error('Source refresh timed out after 12 seconds.'),{name:'RequestTimeoutError'});
  assert.equal(parity.sourceFailureMessage(typeError),'Can’t reach House Courier');
  assert.equal(parity.sourceFailureMessage(timeout),'Can’t reach House Courier');
  assert.equal(parity.sourceFailureMessage(new Error('Source access was denied')),'Source access was denied');
  assert.equal(parity.sourceFailureMessage(null,'Could not load sources'),'Could not load sources');
  assert(app.includes("productParity.sourceFailureMessage(error,'Could not load sources')"));
  assert(app.includes("productParity.sourceFailureMessage(error,'Could not browse this source')"));
});

test('an unconfigured TV does not attempt a source fetch and offers set-up instead of Retry',()=>{
  const start=app.indexOf('function loadSources(){');
  const source=app.slice(start,app.indexOf('\n',start));
  const guard=source.indexOf("if(!connectionConfigured()){");
  assert(guard>0&&guard<source.indexOf('fetchWithTimeout('),'the configuration check precedes the request');
  assert(source.includes("sourceError='This TV is not connected yet'"));
  assert(app.includes('<button class="primary action" data-route="settings">Set up connection</button>'));
  const devices=app.slice(app.indexOf('function loadDevices(){'));
  assert(devices.indexOf('if(!connectionConfigured()){')<devices.indexOf('fetchWithTimeout('),'Devices does not fetch either');
  assert(app.includes("route==='settings'&&!connectionConfigured())first=page.querySelector('[data-endpoint-action=\"change\"]:not([disabled])')"));
});

test('empty and first-run screens tell the viewer to send a video from the phone app',()=>{
  const instruction='Open the BeanHouse app on your phone and send a video to this TV.';
  assert((app.split(instruction).length-1)>=3,'Home, Library and Transfers carry the instruction');
  assert(app.includes('<h3>No videos on this TV yet</h3>'));
  assert(app.includes('<h3>Nothing is being sent right now</h3>'));
  assert(app.includes('<h3>No phones or computers found</h3>'));
  assert(app.includes('<h3>Up Next is empty</h3>'));
  ['<h3>Idle</h3>','<h3>Empty</h3>','<h3>No devices</h3>'].forEach(bare=>assert(!app.includes(bare),bare+' explains nothing'));
});
