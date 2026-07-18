'use strict';

const assert = require('assert');
const policy = require('../public/batch-policy');

const items = [
  { id: 'skipped', deliveryState: 'skipped' },
  { id: 'failed', deliveryState: 'error' },
  { id: 'queued', deliveryState: 'queued' }
];

assert.strictEqual(policy.next(items, 'skipped').id, 'failed', 'skipped work must not auto-advance');
assert.strictEqual(policy.next(items, 'queued').id, 'queued', 'an explicit retry/selection wins');
assert.strictEqual(policy.statusAllowed('preparing','accepted',{}),true);
assert.strictEqual(policy.statusAllowed('paused','accepted',{resumePending:true}),true,'native resume acknowledgments may use accepted');
assert.strictEqual(policy.statusAllowed('paused','accepted',{resumePending:false}),false);
assert.strictEqual(policy.statusAllowed('complete','progress',{}),false,'terminal state cannot be resurrected');
assert.strictEqual(policy.statusAllowed('canceling','complete',{protocolStarted:true}),false,'completion cannot override cancellation');
assert.strictEqual(policy.statusAllowed('preparing','complete',{protocolStarted:false,correlated:false}),false,'legacy completion needs evidence from the current attempt');
assert.strictEqual(policy.statusAllowed('preparing','complete',{correlated:true}),true,'attempt-correlated completion is accepted');
assert.strictEqual(policy.monotonicProgress(100,99),false);
assert.strictEqual(policy.monotonicProgress(100,100),true);
assert.strictEqual(policy.routeGenerationMatches(4,3),false,'stale tagged signaling is rejected');
assert.strictEqual(policy.routeGenerationMatches(4,4),true);
assert.strictEqual(policy.routeGenerationMatches(4,undefined),true,'legacy untagged signaling remains compatible');
assert.strictEqual(policy.next([{ id: 'only', deliveryState: 'skipped' }], null), null);
assert.deepStrictEqual([1, 2, 3, 4, 5, 6].map(attempt => policy.reconnectDelay(attempt, 750, 10000, 0.5)), [750, 1500, 3000, 6000, 10000, 10000], 'random=0.5 reproduces the pure exponential curve');
// Jitter bounds (cycle-7 M3): +/-25% around the exponential value, clamped to [base, ceiling].
assert.strictEqual(policy.reconnectDelay(2, 750, 10000, 0), 1125, 'low roll gives -25%');
assert.strictEqual(policy.reconnectDelay(2, 750, 10000, 1), 1875, 'high roll gives +25%');
assert.strictEqual(policy.reconnectDelay(1, 750, 10000, 0), 750, 'jitter never dips below base');
assert.strictEqual(policy.reconnectDelay(6, 750, 10000, 1), 10000, 'jitter never exceeds ceiling');
for (var jitterTrial = 0; jitterTrial < 200; jitterTrial++) {
  var rolled = policy.reconnectDelay(3, 750, 10000);
  assert.ok(rolled >= 2250 && rolled <= 3750, 'jittered attempt-3 delay stays within +/-25%: ' + rolled);
}
assert.strictEqual(policy.mayRecover(5, 59000, 6, 60000), true);
assert.strictEqual(policy.mayRecover(6, 1000, 6, 60000), false);
assert.strictEqual(policy.mayRecover(1, 60000, 6, 60000), false);
assert.strictEqual(policy.mayAutoAdvance({ enabled: true, connected: true, hasNext: true, transportReady: true, active: false }), true);
assert.strictEqual(policy.mayAutoAdvance({ enabled: true, visible: false, connected: true, hasNext: true, transportReady: true, active: false }), false,'a hidden sender cannot start queued work');
assert.strictEqual(policy.mayAutoAdvance({ enabled: true, sameItem: false, connected: true, hasNext: true, transportReady: true, active: false }), false,'a countdown cannot start a different item after queue mutation');
assert.strictEqual(policy.mayAutoAdvance({ enabled: true, suspended: true, connected: true, hasNext: true, transportReady: true, active: false }), false);
assert.strictEqual(policy.mayAutoAdvance({ enabled: true, connected: true, hasNext: true, transportReady: false, active: false }), false);
assert.strictEqual(policy.canApplyRemoteCandidate(false,4,4),false,'candidates wait for a remote description');
assert.strictEqual(policy.canApplyRemoteCandidate(true,4,3),false,'stale candidates are rejected');
assert.strictEqual(policy.canApplyRemoteCandidate(true,4,4),true);
const pendingCandidates=[];assert.strictEqual(policy.bufferRemoteCandidate(pendingCandidates,{candidate:'a'},2),true);assert.strictEqual(policy.bufferRemoteCandidate(pendingCandidates,{candidate:'b'},2),true);assert.strictEqual(policy.bufferRemoteCandidate(pendingCandidates,{candidate:'c'},2),false,'pre-description ICE buffering is capped under peer pressure');assert.deepStrictEqual(pendingCandidates.map(item=>item.candidate),['a','b']);
assert.strictEqual(policy.diagnosticPendingStart([{id:'a'},{id:'b'},{id:'c'}],'b'),2);
assert.strictEqual(policy.diagnosticPendingStart([{event_id:'a'},{event_id:'b'},{event_id:'c'}],'b'),2,'production diagnostic event IDs advance the cursor');
assert.strictEqual(policy.diagnosticPendingStart([{id:'a'},{id:'b'}],'missing'),0);
assert.strictEqual(policy.hasPendingDiagnostics([{event_id:'a'},{event_id:'b'}],'b'),false,'an uploaded cursor at the tail cannot create a self-sustaining diagnostic upload');
assert.strictEqual(policy.hasPendingDiagnostics([{event_id:'a'},{event_id:'b'}],'a'),true);
assert.strictEqual(policy.hasPendingDiagnostics([],''),false);
assert.strictEqual(policy.deadlineExpired(1000,60999,60000),false);
assert.strictEqual(policy.deadlineExpired(1000,61000,60000),true,'bounded waits expire at their deadline');
assert.strictEqual(policy.shouldWarnBeforeUnload(false,[{deliveryState:'queued'}]),true);
assert.strictEqual(policy.shouldWarnBeforeUnload(false,[{deliveryState:'skipped'}]),true,'retained skipped work still needs an unload warning');
assert.strictEqual(policy.shouldWarnBeforeUnload(false,[{deliveryState:'complete'}]),false);
assert.strictEqual(policy.canStartTransfer({deliveryState:'queued',preflight:'ready'}),true);
assert.strictEqual(policy.canStartTransfer({deliveryState:'queued',preflight:'ready',identityError:'read failed'}),false);
assert.strictEqual(policy.selectionSummary({added:2,unsupported:1,empty:1},46),'2 added · 1 unsupported · 1 empty · 46 slots available');

console.log('BeanHouse batch policy checks passed');
