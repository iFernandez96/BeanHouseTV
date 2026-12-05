'use strict';
// tv-input-launchers/launcher.html: run counter, in-flight guard, Back key,
// watchdog and failure exits (audit L1-L5, L9). Runs the real page script
// against a fake `tizen`, document and clock. No device contact.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const templatePath=path.join(__dirname,'..','..','tv-input-launchers','launcher.html');
if(!fs.existsSync(templatePath)){
  test('HDMI launcher template is not part of this checkout',{skip:'tv-input-launchers/launcher.html not found'},()=>{});
  return;
}
const html=fs.readFileSync(templatePath,'utf8');
const scriptMatch=/<script>([\s\S]*?)<\/script>/.exec(html);
assert(scriptMatch,'launcher.html must contain one inline script');
const script=scriptMatch[1].replace(/__HDMI_NUMBER__/g,'2');

function harness(options){
  options=options||{};
  let now=1000000;
  let timerId=0;
  const timers=new Map();
  const listeners={};
  const log=[];
  const pill={textContent:'',style:{display:'none'}};
  const state={exits:0,sources:[],setSource:[],launches:[],shows:[],pending:{}};
  const document={hidden:false,body:options.noBody?null:{style:{}},documentElement:{style:{}},
    getElementById(id){return id==='n'&&this.body?pill:null;},
    addEventListener(type,handler){(listeners[type]=listeners[type]||[]).push(handler);}};
  const tizen={
    systeminfo:{getPropertyValue(name,success,failure){state.sources.push(name);state.pending.sources={success,failure};}},
    tvwindow:{
      setSource(source,success,failure,type){state.setSource.push({source,type});state.pending.setSource={success,failure};},
      show(success,failure,rect,type){state.shows.push({rect,type});state.pending.show={success,failure};}},
    application:{
      launch(id,success,failure){state.launches.push(id);if(options.launchThrows)throw new Error('launch blew up');state.pending.launch={success,failure};},
      getCurrentApplication(){return{exit(){state.exits++;}};}}};
  const ctx={document,tizen,window:{},console:{log(line){log.push(line);}},JSON,Math,String,Number,
    Date:{now(){return now;}},
    setTimeout(callback,ms){timers.set(++timerId,{callback,due:now+ms});return timerId;},
    clearTimeout(id){timers.delete(id);}};
  ctx.window=ctx;
  vm.createContext(ctx);
  const h={state,pill,log,document,listeners,timers,
    // Advance the wall clock and fire due timers, like a visible, running page.
    advance(ms){const target=now+ms;for(;;){let next=null;for(const [id,timer] of timers)if(timer.due<=target&&(!next||timer.due<next.timer.due))next={id,timer};if(!next)break;timers.delete(next.id);now=Math.max(now,next.timer.due);next.timer.callback();}now=target;},
    // The app is hidden: the clock moves, nothing runs. Timers fire late once it is shown again.
    sleep(ms){now+=ms;},
    fireDueTimers(){h.advance(0);},
    emit(type,event){(listeners[type]||[]).forEach(handler=>handler(event||{}));},
    sources(list){state.pending.sources.success(list||{connected:[{type:'HDMI',number:1},{type:'HDMI',number:2}],disconnected:[]});},
    switched(){state.pending.setSource.success();},
    viewerOpened(){state.pending.launch.success();},
    happyPath(){h.sources();h.switched();h.viewerOpened();}};
  vm.runInContext(script,ctx);
  return h;
}

test('proven sequence: VIDEOSOURCE lookup, setSource on MAIN, launch the TV viewer, exit',()=>{
  const h=harness();
  assert.deepEqual(h.state.sources,['VIDEOSOURCE']);
  assert.equal(h.state.setSource.length,0,'setSource waits for the source list');
  h.sources();
  assert.equal(h.state.setSource.length,1);
  assert.equal(h.state.setSource[0].type,'MAIN');
  assert.equal(h.state.setSource[0].source.number,2,'the enumerated source object is passed, not a hand-built one');
  assert.equal(h.state.launches.length,0,'the viewer is launched only after the switch succeeded');
  h.switched();
  assert.deepEqual(h.state.launches,['org.tizen.tv-viewer']);
  assert.equal(h.state.exits,0);
  h.viewerOpened();
  assert.equal(h.state.exits,1,'exit() (not hide) once the viewer is up');
  assert.equal(h.pill.style.display,'none','nothing is drawn on success');
});

test('a disconnected port is still selected',()=>{
  const h=harness();
  h.sources({connected:[{type:'HDMI',number:1}],disconnected:[{type:'hdmi',number:'2'}]});
  assert.equal(h.state.setSource.length,1);
});

test('L1: a visibilitychange during a cold start does not run the switch twice',()=>{
  const h=harness();
  h.advance(200);
  h.emit('visibilitychange');
  assert.equal(h.state.sources.length,1);
  h.happyPath();
  assert.equal(h.state.setSource.length,1);
  assert.equal(h.state.launches.length,1);
  assert.equal(h.state.exits,1);
});

test('L1: being shown again later starts a new switch, and callbacks of the old run are ignored',()=>{
  const h=harness();
  h.sources();h.switched();
  const staleViewerCallback=h.state.pending.launch.success;
  h.sleep(10*60*1000);
  h.emit('visibilitychange');
  assert.equal(h.state.sources.length,2,'a resume switches again');
  staleViewerCallback();
  assert.equal(h.state.exits,0,'a stale callback cannot exit during the newer switch');
  h.happyPath();
  assert.equal(h.state.exits,1);
});

test('L1: a viewer callback held back while hidden restarts the switch instead of exiting',()=>{
  const h=harness();
  h.sources();h.switched();
  h.sleep(10*60*1000);
  h.viewerOpened();
  assert.equal(h.state.exits,0,'exiting here would cancel the launch the user just asked for');
  assert.equal(h.state.sources.length,2,'the switch is started again');
  h.emit('visibilitychange');
  assert.equal(h.state.sources.length,2,'the following visibilitychange does not double-fire');
  h.happyPath();
  assert.equal(h.state.exits,1);
});

test('L1: the automatic restart happens once; a second held-back callback exits',()=>{
  const h=harness();
  h.sources();h.switched();
  h.sleep(60000);
  h.viewerOpened();
  h.sources();h.switched();
  h.sleep(60000);
  h.viewerOpened();
  assert.equal(h.state.exits,1);
  assert.equal(h.state.sources.length,2);
});

test('L1: a hidden document does not trigger a run',()=>{
  const h=harness();
  h.happyPath();
  h.sleep(60000);
  h.document.hidden=true;
  h.emit('visibilitychange');
  assert.equal(h.state.sources.length,1);
});

test('L2: Back (10009) exits at any time; other keys do not',()=>{
  const h=harness();
  h.emit('keydown',{keyCode:13});
  assert.equal(h.state.exits,0);
  h.emit('keydown',{keyCode:10009});
  assert.equal(h.state.exits,1);
  h.sources();
  assert.equal(h.state.setSource.length,0,'callbacks after the exit request are ignored');
});

test('L2: viewer launch failure falls back to tvwindow.show and stays open when that works',()=>{
  const h=harness();
  h.sources();h.switched();
  h.state.pending.launch.failure({name:'NotFoundError'});
  assert.equal(h.state.shows.length,1);
  assert.deepEqual(Array.from(h.state.shows[0].rect),['0px','0px','1920px','1080px']);
  assert.equal(h.state.shows[0].type,'MAIN');
  h.state.pending.show.success();
  h.advance(60000);
  assert.equal(h.state.exits,0,'the page carries the picture, so it stays');
  assert.equal(h.pill.style.display,'none');
  h.emit('keydown',{keyCode:10009});
  assert.equal(h.state.exits,1,'Back still leaves');
});

test('L2: when the fallback fails too, the message shows and the app exits after a few seconds',()=>{
  const h=harness();
  h.sources();h.switched();
  h.state.pending.launch.failure({name:'NotFoundError'});
  h.state.pending.show.failure({name:'UnknownError'});
  assert.equal(h.pill.textContent,'Show failed: UnknownError');
  assert.equal(h.pill.style.display,'block');
  h.advance(3900);
  assert.equal(h.state.exits,0);
  h.advance(200);
  assert.equal(h.state.exits,1);
});

test('L2: a viewer launch that throws shows the error and exits',()=>{
  const h=harness({launchThrows:true});
  h.sources();h.switched();
  assert.equal(h.pill.textContent,'Viewer error: launch blew up');
  h.advance(4100);
  assert.equal(h.state.exits,1);
});

test('failures before the switch show a message, then exit',()=>{
  for(const [act,text] of [
    [h=>h.sources({connected:[{type:'HDMI',number:1}],disconnected:[]}),'HDMI 2 not found'],
    [h=>h.state.pending.sources.failure({name:'NotSupportedError'}),'Inputs unavailable: NotSupportedError'],
    [h=>{h.sources();h.state.pending.setSource.failure({name:'InvalidValuesError'});},'Switch failed: InvalidValuesError']]){
    const h=harness();
    act(h);
    assert.equal(h.pill.textContent,text);
    assert.equal(h.state.exits,0);
    h.advance(4100);
    assert.equal(h.state.exits,1,text);
  }
});

test('L3: the TV never answering ends in a message and an exit, not a stuck screen',()=>{
  const h=harness();
  h.advance(7900);
  assert.equal(h.pill.style.display,'none');
  h.advance(200);
  assert.equal(h.pill.textContent,'HDMI 2: the TV did not answer');
  h.advance(4100);
  assert.equal(h.state.exits,1);
});

test('L3: the watchdog also covers setSource and the viewer launch, and is disarmed by progress',()=>{
  const silentSwitch=harness();
  silentSwitch.advance(5000);
  silentSwitch.sources();
  silentSwitch.advance(8100);
  assert.equal(silentSwitch.pill.textContent,'HDMI 2: the TV did not answer');

  const silentViewer=harness();
  silentViewer.sources();silentViewer.switched();
  silentViewer.advance(8100);
  assert.equal(silentViewer.pill.textContent,'HDMI 2: the TV viewer did not open');
  silentViewer.advance(4100);
  assert.equal(silentViewer.state.exits,1);

  const fine=harness();
  fine.advance(3000);fine.sources();fine.advance(3000);fine.switched();fine.advance(3000);fine.viewerOpened();
  assert.equal(fine.state.exits,1);
  assert.equal(fine.pill.style.display,'none','a slow but answering TV never sees the watchdog message');
});

test('L3: a watchdog that fires only after the app was hidden for a long time does not report a failure',()=>{
  const h=harness();
  h.sources();h.switched();
  h.sleep(30*60*1000);
  h.fireDueTimers();
  assert.equal(h.pill.style.display,'none');
  assert.equal(h.state.exits,0);
  assert.equal(h.state.sources.length,2,'it is treated as a new activation');
});

test('L4/L5: black empty page, pill hidden by default, script in <head>, message painted once the body exists',()=>{
  assert(/html, body \{[^}]*background: #000;/.test(html));
  assert(/#n \{ display: none;/.test(html));
  assert(html.indexOf('<script>')<html.indexOf('</head>'),'the script runs from <head>');
  assert(/<body><div id="n"><\/div><\/body>/.test(html),'the body holds only the hidden status element');
  assert(!/Switching to HDMI/.test(html),'no status text on the normal path');
  const h=harness({noBody:true});
  h.state.pending.sources.failure({name:'NotSupportedError'});
  assert.equal(h.pill.textContent,'','nothing to paint into yet');
  h.document.body={style:{}};
  h.emit('DOMContentLoaded');
  assert.equal(h.pill.textContent,'Inputs unavailable: NotSupportedError');
  assert.equal(h.pill.style.display,'block');
});

test('L9: per-stage timing marks are written to the console once per run, with no network use',()=>{
  const h=harness();
  h.advance(120);h.sources();h.advance(900);h.switched();h.advance(300);h.viewerOpened();
  assert.equal(h.log.length,1);
  assert(h.log[0].indexOf('[bhInput] HDMI 2 ')===0);
  const marks=JSON.parse(h.log[0].slice('[bhInput] HDMI 2 '.length));
  assert.deepEqual(marks.map(entry=>entry[0]),['run:start','sources','switched','viewer','exit']);
  assert.deepEqual(marks.map(entry=>entry[1]),[0,120,1020,1320,1320]);
  assert(!/fetch\(|XMLHttpRequest|WebSocket|localStorage/.test(script));
});

test('the template stays on the sequence that was proven on the TV',()=>{
  assert(!/setSource\(\s*\{/.test(script),'no hand-built source object');
  assert(!/\.hide\(\)/.test(script),'exit(), not hide()');
  assert(/getPropertyValue\('VIDEOSOURCE'/.test(script));
  assert(/setSource\(source,[\s\S]*?'MAIN'\)/.test(script));
  assert(/var VIEWER = 'org\.tizen\.tv-viewer'/.test(script));
});
