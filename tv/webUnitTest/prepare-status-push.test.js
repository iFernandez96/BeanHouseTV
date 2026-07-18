'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');

function functionSource(name) {
  const match = app.match(new RegExp('  function ' + name + '\\([^\\n]+'));
  assert(match, `missing ${name}`);
  return match[0];
}

// The signaling channel consumes sender prepare-status frames.
assert(app.includes("if(msg.type==='prepare-status')applyPreparationPush(msg)"), 'WS prepare-status frames must be handled');

// Poll failures do not abort a prepare while the WS is still connected
// (sender restart / recovering tolerance).
assert(app.includes("if(preparation.pollFailures>=5&&!(ws&&ws.readyState===1))"), 'poll failures must be tolerated while the signal socket is up');

// A matching push frame updates state through the normal merge/finish path
// and stamps the push clock; foreign IDs are ignored.
{
  let merged = null, finished = 0;
  const context = {
    plainObject(value) { return !!value && typeof value === 'object' && !Array.isArray(value); },
    preparation: { id: 'job-1', state: 'transcoding', pollFailures: 3 },
    preparationGeneration: 4, preparationPushAt: 0,
    isPreparationTerminal(state) { return ['ready', 'failed', 'canceled'].indexOf(String(state || '').toLowerCase()) >= 0; },
    mergePreparationResult(result) { merged = result; },
    finishPreparationUpdate(generation) { finished = generation; },
    String, Date
  };
  vm.createContext(context);
  vm.runInContext(`${functionSource('applyPreparationPush')}\nthis.push=applyPreparationPush;`, context);
  context.push({ type: 'prepare-status', id: 'other-job', state: 'transcoding', progress: 10 });
  assert.equal(merged, null, 'frames for another job are ignored');
  context.push({ type: 'prepare-status', id: 'job-1', state: 'transcoding', progress: 42, etaSeconds: 90 });
  assert.equal(merged.progress, 42);
  assert.equal(finished, 4, 'push flows through finishPreparationUpdate with the live generation');
  assert.equal(context.preparation.pollFailures, 0, 'a live frame clears accumulated poll failures');
  assert(context.preparationPushAt > 0, 'push clock is stamped for poll suppression');
  context.preparation.state = 'ready';
  merged = null;
  context.push({ type: 'prepare-status', id: 'job-1', state: 'transcoding', progress: 50 });
  assert.equal(merged, null, 'terminal preparations ignore late frames');
}

// While frames are fresh the 1Hz HTTP poll is demoted to a ~10s recovery
// check that performs no request; a stale push clock polls immediately.
{
  let fetches = 0;
  const scheduled = [];
  const context = {
    preparation: { id: 'job-1', state: 'transcoding' },
    preparationGeneration: 7, preparationPushAt: Date.now(),
    isPreparationTerminal() { return false; },
    schedulePreparationPoll(generation, delay) { scheduled.push({ generation, delay }); },
    fetchWithTimeout() { fetches += 1; return { then() { return { then() { return { catch() {} }; } }; } }; },
    desktopUrl(path) { return 'http://desk' + path; },
    encodeURIComponent, sourceToken: 't', Date, String, Number, Math
  };
  vm.createContext(context);
  vm.runInContext(`${functionSource('pollPreparation')}\nthis.poll=pollPreparation;`, context);
  context.poll(7);
  assert.equal(fetches, 0, 'fresh WS frames suppress the HTTP poll');
  assert.deepEqual(scheduled, [{ generation: 7, delay: 10000 }], 'poll becomes a 10s recovery check');
  context.preparationPushAt = Date.now() - 11000;
  context.poll(7);
  assert.equal(fetches, 1, 'a silent sender (old protocol or stalled WS) falls back to HTTP polling');
}

console.log('BeanHouseTV prepare-status push consumption contracts passed');
