'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const ambient=require('../js/ambient-cats.js');

function harness(){
  let clock=1000,id=0,timers=new Map(),events=[];
  const director=ambient.create({
    now:()=>clock,
    durationFor:state=>({sleep:45000,'coco-climb':9300,wake:11460,'red-dot':15380,playfight:12380,settle:13680})[state],
    setTimer:(callback,delay)=>{const key=++id;timers.set(key,{callback,delay});return key;},
    clearTimer:key=>timers.delete(key),
    onScene:(state,snapshot)=>events.push({state,reason:snapshot.reason})
  });
  return{director,events,timers,advance(){const entry=timers.values().next().value;assert(entry);clock+=entry.delay;timers.clear();entry.callback();},tick(ms){clock+=ms;}};
}

test('ambient lifecycle starts asleep and completes the full story in order',()=>{
  const h=harness();
  h.director.start();
  assert.equal(h.events.at(-1).state,'sleep');
  for(let index=0;index<5;index++)h.advance();
  assert.deepEqual(h.events.filter(item=>item.reason==='transition').map(item=>item.state),['coco-climb','wake','red-dot','playfight','settle']);
  h.advance();
  assert.equal(h.events.at(-1).state,'sleep');
  assert.equal(h.director.snapshot().cycle,1);
});

test('pause and resume preserve the remaining scene time',()=>{
  const h=harness();
  h.director.start();
  h.tick(17000);
  const paused=h.director.pause();
  assert.equal(paused.state,'sleep');
  assert.equal(paused.remaining,28000);
  assert.equal(h.timers.size,0);
  assert.equal(h.events.length,1,'pausing must not restart the visible GIF');
  h.director.resume();
  assert.equal(h.timers.values().next().value.delay,28000);
  assert.equal(h.events.length,1,'resuming must not restart the visible GIF');
});

test('redundant start calls do not restart a running scene',()=>{
  const h=harness();
  h.director.start();
  h.director.start();
  assert.equal(h.events.length,1);
  assert.equal(h.timers.size,1);
});

test('a scene receives its full duration only after its asset is presented',()=>{
  let ready,timers=[];
  const director=ambient.create({
    durationFor:()=>5000,
    setTimer:(callback,delay)=>{timers.push({callback,delay});return timers.length;},
    clearTimer:()=>{},
    onScene:(state,snapshot,presented)=>{ready=presented;}
  });
  director.start();
  assert.equal(timers.length,0,'loading time must not consume scene time');
  ready();
  assert.equal(timers.length,1);
  assert.equal(timers[0].delay,5000);
});

test('backgrounding while the successor asset loads re-emits it with a full duration',()=>{
  let clock=1000,ready,timers=[];
  const events=[];
  const director=ambient.create({
    now:()=>clock,
    durationFor:state=>state==='sleep'?45000:9300,
    setTimer:(callback,delay)=>{timers.push({callback,delay});return timers.length;},
    clearTimer:()=>{},
    onScene:(state,snapshot,presented)=>{events.push({state,reason:snapshot.reason});ready=presented;}
  });
  director.start();
  ready();
  clock+=45000;
  timers.shift().callback();
  assert.equal(director.snapshot().state,'coco-climb');
  assert.equal(director.snapshot().dueAt,0,'an unpresented scene must not retain the prior deadline');
  director.pause();
  assert.equal(director.snapshot().remaining,9300);
  director.resume();
  assert.equal(events.at(-1).state,'coco-climb','resume must request the interrupted scene again');
  ready();
  assert.equal(timers.at(-1).delay,9300,'the scene receives its complete post-presentation duration');
});

test('only declared scenes are accepted and transitions wrap to sleep',()=>{
  assert.equal(ambient.normalizeState('unknown'),'sleep');
  assert.equal(ambient.nextState('settle'),'sleep');
  assert.deepEqual(ambient.STATES,['sleep','coco-climb','wake','red-dot','playfight','settle']);
});
