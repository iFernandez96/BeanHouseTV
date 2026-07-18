'use strict';

const assert=require('assert');
const {BoundedWorkQueue,GenerationGate}=require('../work-queue');

(async()=>{
  const gates=[];
  const queue=new BoundedWorkQueue({name:'hash',concurrency:1,queueLimit:1});
  const first=queue.schedule(()=>new Promise(resolve=>gates.push(()=>resolve('first'))));
  const second=queue.schedule(()=>new Promise(resolve=>gates.push(()=>resolve('second'))));
  await assert.rejects(queue.schedule(()=>Promise.resolve('third')),error=>error.code==='HASH_OVERLOAD'&&error.httpStatus===503&&error.retryAfter===2);
  assert.deepStrictEqual(queue.snapshot(),{active:1,queued:1,concurrency:1,queueLimit:1});
  gates.shift()();assert.strictEqual(await first,'first');
  await new Promise(resolve=>setImmediate(resolve));
  assert.strictEqual(queue.snapshot().active,1);
  gates.shift()();assert.strictEqual(await second,'second');
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepStrictEqual(queue.snapshot(),{active:0,queued:0,concurrency:1,queueLimit:1});
  const gate=new GenerationGate(),captured=gate.capture();assert.strictEqual(gate.current(captured),true);gate.invalidate();assert.strictEqual(gate.current(captured),false,'late work cannot publish after invalidation');assert.strictEqual(gate.current(gate.capture()),true);
  console.log('Bounded work queue checks passed');
})().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
