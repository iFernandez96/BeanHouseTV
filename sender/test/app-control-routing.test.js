'use strict';

// App-control-plane routing contract (docs/control-panel/app-control-protocol.md §9),
// driven by the shared golden fixtures in docs/control-panel/fixtures. Mirrors the
// navigation-audit contract style (source assertions) plus a live routing pass
// against a spawned server with one TV and two sender sockets.

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { WebSocket } = require('ws');

const serverSource = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const fixturesDir = path.join(__dirname, '..', 'docs', 'control-panel', 'fixtures');
function fixture(name) { return JSON.parse(fs.readFileSync(path.join(fixturesDir, name + '.json'), 'utf8')); }

// --- Source contract ---------------------------------------------------------
const blockStart = serverSource.indexOf("if (message.type === 'app-command')");
const blockEnd = serverSource.indexOf("if (message.type === 'diagnostic'");
assert(blockStart >= 0 && blockEnd > blockStart, 'the app-control block sits before the diagnostic branch');
const block = serverSource.slice(blockStart, blockEnd);
assert(blockStart > serverSource.indexOf('Invalid navigation audit message'), 'the app-control block sits after the navigation-audit branch');
assert(block.includes('senderConnectionId: socket.connectionId'), 'app-command must inject the commanding phone connection id');
assert(block.includes('app_command_routed'));
assert(block.includes('app_ack_undelivered'));
assert(block.includes('serverRouteToAckMs'), 'ack telemetry must use one server-monotonic clock');
assert(block.includes("eventLog('INFO', 'appcontrol', 'app_ack_routed'"), 'successful ack phases must be visible in release logs');
assert(block.includes('sendMany(room.senders, message)'), 'telemetry and hello fan out to every sender');
assert((block.match(/return;/g) || []).length >= 3, 'each app-* branch must return so it cannot fall through');
assert(block.includes("'Invalid app-command'"));
const registrationBlock = serverSource.slice(serverSource.indexOf("if (message.type === 'register')"), serverSource.indexOf("if (!socket.code || !socket.role)"));
assert(registrationBlock.includes('room.appCommandRoutes.clear();room.telemetryCache={}'), 'every fresh or replacement TV registration must clear stale command routes');
// No command-name whitelist: the server must never gate on individual command names.
for (const name of ['dpad', 'transport', 'seek-to', 'set-volume', 'set-mute', 'navigate-to-screen']) {
  assert(!block.includes(`'${name}'`), `the server must not whitelist command names (found '${name}')`);
}

// --- Live routing against the shared fixtures --------------------------------
const port = 18797;
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'beanhouse-appcontrol-'));
const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
  env: { ...process.env, BEANHOUSE_PORT: String(port), BEANHOUSE_HOST: '127.0.0.1', BEANHOUSE_SOURCE_TOKEN: 'app-control-test-token', BEANHOUSE_MEDIA_ROOTS: root, BEANHOUSE_SOURCE_REGISTRY_FILE: path.join(root, 'source-roots.json'), BEANHOUSE_DIAGNOSTICS_DIR: path.join(root, 'diagnostics'), BEANHOUSE_PREPARE_DIR: path.join(root, 'prepared') },
  stdio: ['ignore', 'pipe', 'pipe']
});
let serverLog = '';
child.stdout.on('data', data => { serverLog += String(data); });
child.stderr.on('data', data => { serverLog += String(data); });

function waitForServer() {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Server did not start')), 5000);
    const check = () => { if (/"event":"server_ready"|Beam Sender ready/.test(serverLog)) { clearTimeout(timeout); resolve(); } else setTimeout(check, 25); };
    check();
    child.once('exit', code => reject(new Error(`Server exited early (${code}): ${serverLog}`)));
  });
}

function waitForLog(predicate, label, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const check = () => {
      if (predicate(serverLog)) resolve();
      else if (Date.now() - started >= timeoutMs) reject(new Error(`Timed out waiting for ${label}`));
      else setTimeout(check, 10);
    };
    check();
  });
}

function connect(registerFrame) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    socket.inbox = [];
    socket.waiters = [];
    socket.on('message', raw => {
      const frame = JSON.parse(raw.toString());
      const index = socket.waiters.findIndex(waiter => waiter.predicate(frame));
      if (index >= 0) socket.waiters.splice(index, 1)[0].resolve(frame);
      else socket.inbox.push(frame);
    });
    socket.on('error', reject);
    socket.on('open', () => { socket.send(JSON.stringify(registerFrame)); resolve(socket); });
  });
}

function nextFrame(socket, predicate, label, timeoutMs = 3000) {
  const index = socket.inbox.findIndex(predicate);
  if (index >= 0) return Promise.resolve(socket.inbox.splice(index, 1)[0]);
  return new Promise((resolve, reject) => {
    const waiter = { predicate, resolve };
    const timer = setTimeout(() => {
      const at = socket.waiters.indexOf(waiter);
      if (at >= 0) socket.waiters.splice(at, 1);
      reject(new Error(`Timed out waiting for ${label}`));
    }, timeoutMs);
    waiter.resolve = frame => { clearTimeout(timer); resolve(frame); };
    socket.waiters.push(waiter);
  });
}

function assertNoFrame(socket, predicate, label, settleMs = 400) {
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      if (socket.inbox.some(predicate)) reject(new Error(`Unexpected frame: ${label}`));
      else resolve();
    }, settleMs);
  });
}

async function main() {
  await waitForServer();

  // Fixtures 1-2: register replies.
  const tv = await connect(fixture('register-tv').frame);
  assert.deepStrictEqual((await nextFrame(tv, frame => frame.type === 'registered', 'tv registered')).role, 'tv');
  const senderA = await connect(fixture('register-sender').frame);
  assert.deepStrictEqual((await nextFrame(senderA, frame => frame.type === 'registered', 'sender registered')).role, 'sender');
  const senderB = await connect(fixture('register-sender').frame);
  await nextFrame(senderB, frame => frame.type === 'registered', 'second sender registered');
  await nextFrame(tv, frame => frame.type === 'peer-ready' && frame.role === 'sender', 'tv sees a sender');
  // Late-joiner hello contract: EVERY sender join nudges the TV, so a second phone also
  // triggers an app-hello re-emit (there is no hello cache to replay from the server).
  await nextFrame(tv, frame => frame.type === 'peer-ready' && frame.role === 'sender', 'tv nudged again for the second sender');

  // Fixture 39: app-command sender -> TV, senderConnectionId injected, payload preserved.
  const routeCommand = fixture('route-app-command-to-tv');
  senderA.send(JSON.stringify(routeCommand.frame));
  const deliveredCommand = await nextFrame(tv, frame => frame.type === 'app-command', 'app-command at the TV');
  assert.strictEqual(deliveredCommand.cid, routeCommand.frame.cid);
  assert.strictEqual(deliveredCommand.name, routeCommand.frame.name);
  assert.deepStrictEqual(deliveredCommand.args, routeCommand.frame.args);
  assert.strictEqual(deliveredCommand.ts, routeCommand.frame.ts);
  assert(typeof deliveredCommand.senderConnectionId === 'string' && deliveredCommand.senderConnectionId.length > 0, 'senderConnectionId injected');
  const senderAConnectionId = deliveredCommand.senderConnectionId;

  // Fixture 40: app-ack routes to exactly the commanding sender.
  const routeAck = fixture('route-app-ack-to-sender');
  tv.send(JSON.stringify({ ...routeAck.frame, targetConnectionId: senderAConnectionId, phase: 'received', result: undefined }));
  const receivedAck = await nextFrame(senderA, frame => frame.type === 'app-ack' && frame.phase === 'received', 'received app-ack at sender A');
  assert.strictEqual(receivedAck.cid, routeAck.frame.cid);
  tv.send(JSON.stringify({ ...routeAck.frame, targetConnectionId: senderAConnectionId }));
  const deliveredAck = await nextFrame(senderA, frame => frame.type === 'app-ack', 'app-ack at sender A');
  assert.strictEqual(deliveredAck.cid, routeAck.frame.cid);
  assert.strictEqual(deliveredAck.phase, 'applied');
  assert.deepStrictEqual(deliveredAck.result, routeAck.frame.result);
  await assertNoFrame(senderB, frame => frame.type === 'app-ack', 'app-ack leaked to the other sender');

  // Fixture 41: unknown ack target -> undelivered, logged, no crash.
  tv.send(JSON.stringify(fixture('route-app-ack-unknown-target').frame));
  await assertNoFrame(senderA, frame => frame.type === 'app-ack', 'ack with unknown target delivered');
  await assertNoFrame(senderB, frame => frame.type === 'app-ack', 'ack with unknown target delivered');

  // Fixture 42: telemetry fans out to ALL senders.
  const fanout = fixture('route-telemetry-fanout');
  tv.send(JSON.stringify(fanout.frame));
  const telemetryA = await nextFrame(senderA, frame => frame.type === 'app-telemetry', 'telemetry at sender A');
  const telemetryB = await nextFrame(senderB, frame => frame.type === 'app-telemetry', 'telemetry at sender B');
  assert.deepStrictEqual(telemetryA, fanout.frame);
  assert.deepStrictEqual(telemetryB, fanout.frame);

  // app-hello rides the same fan-out path (fixture 3 frame shape).
  const hello = fixture('hello-modern');
  tv.send(JSON.stringify(hello.frame));
  assert.deepStrictEqual(await nextFrame(senderA, frame => frame.type === 'app-hello', 'hello at sender A'), hello.frame);
  assert.deepStrictEqual(await nextFrame(senderB, frame => frame.type === 'app-hello', 'hello at sender B'), hello.frame);

  // Retained last-value replay: a sender that joins AFTER the TV emitted hello + telemetry must be
  // replayed that state on join, to THIS socket only, with NO re-send from the TV (the test TV is a
  // dumb socket that emits nothing further). This is the fix for "connect while playback is paused →
  // now-playing appears immediately" instead of a blank mirror until the next play/pause.
  const senderC = await connect(fixture('register-sender').frame);
  await nextFrame(senderC, frame => frame.type === 'registered', 'third sender registered');
  assert.deepStrictEqual(await nextFrame(senderC, frame => frame.type === 'app-hello', 'retained hello at late joiner'), hello.frame);
  assert.deepStrictEqual(await nextFrame(senderC, frame => frame.type === 'app-telemetry', 'retained telemetry at late joiner'), fanout.frame);
  // The replay is unicast to the joiner: it must not re-broadcast to senders already in the room.
  await assertNoFrame(senderA, frame => frame.type === 'app-telemetry', 'retained replay leaked to an existing sender');
  senderC.close();

  // Fixture 43: an app-command from the tv role is rejected with an error.
  tv.send(JSON.stringify(fixture('route-appcmd-from-tv-rejected').frame));
  const rejection = await nextFrame(tv, frame => frame.type === 'error', 'rejection error at the TV');
  assert.strictEqual(rejection.message, 'Invalid app-command');

  // A missing cid is rejected the same way and never reaches the TV.
  senderA.send(JSON.stringify({ type: 'app-command', name: 'dpad', args: { key: 'up' } }));
  const cidRejection = await nextFrame(senderA, frame => frame.type === 'error', 'missing-cid rejection');
  assert.strictEqual(cidRejection.message, 'Invalid app-command');
  await assertNoFrame(tv, frame => frame.type === 'app-command', 'cid-less command delivered');

  // app-telemetry from a sender role must NOT fan out (role gate).
  senderA.send(JSON.stringify(fanout.frame));
  await assertNoFrame(senderB, frame => frame.type === 'app-telemetry', 'sender-origin telemetry fanned out');

  // Fixture 44 property on the CURRENT server: unknown types are silently dropped
  // (no error, no delivery) — the compatibility contract legacy servers relied on.
  senderA.send(JSON.stringify({ type: 'app-future-nonsense', cid: 'x'.repeat(12) }));
  await assertNoFrame(senderA, frame => frame.type === 'error', 'unknown type produced an error');

  // Routing block did not fall through into unrelated branches: the TV received
  // exactly one app-command in this whole run.
  assert.strictEqual(tv.inbox.filter(frame => frame.type === 'app-command').length, 0, 'no duplicate app-command deliveries');

  assert(serverLog.includes('app_command_routed'), 'app_command_routed must be logged');
  assert(serverLog.includes('app_ack_undelivered'), 'app_ack_undelivered must be logged');
  assert(serverLog.includes('"operation":"app_ack_routed"'), 'successful ack phases must be logged');
  assert(/"serverRouteToAckMs":[0-9.]+/.test(serverLog), 'ack log must include same-clock route latency');
  assert(/"serverReceivedToTerminalMs":[0-9.]+/.test(serverLog), 'terminal ack log must include received-to-terminal latency');

  // Cycle-7 network H1: when a NEW TV socket replaces the current one (TV app
  // relaunch/reconnect), every sender must receive peer-left role:'tv' so phones
  // reset their telemetry seq high-water marks. The replaced socket never passes
  // clean()'s isRoomMember check, so the register path has to emit it explicitly.
  senderA.inbox.length = 0; senderB.inbox.length = 0; // drain stale peer-ready frames
  const pendingBeforeReplacement = { type: 'app-command', cid: 'tv-replacement-route', name: 'dpad', args: { key: 'right' } };
  senderA.send(JSON.stringify(pendingBeforeReplacement));
  await nextFrame(tv, frame => frame.type === 'app-command' && frame.cid === pendingBeforeReplacement.cid, 'pending command at old TV before replacement');
  const tvClosed = new Promise(resolve => tv.once('close', code => resolve(code)));
  const tv2 = await connect(fixture('register-tv').frame);
  await nextFrame(tv2, frame => frame.type === 'registered', 'replacement tv registered');
  await nextFrame(senderA, frame => frame.type === 'peer-left' && frame.role === 'tv', 'peer-left tv at sender A on replacement');
  await nextFrame(senderB, frame => frame.type === 'peer-left' && frame.role === 'tv', 'peer-left tv at sender B on replacement');
  assert.strictEqual(await tvClosed, 4001, 'old TV socket closed with the replacement code');
  // The room re-arms afterwards: peer-left precedes the fresh peer-ready pair.
  await nextFrame(tv2, frame => frame.type === 'peer-ready' && frame.role === 'sender', 'replacement tv nudged');
  await nextFrame(senderA, frame => frame.type === 'peer-ready' && frame.role === 'tv', 'sender A re-armed after replacement');
  assert.strictEqual(senderA.inbox.filter(frame => frame.type === 'peer-left').length, 0, 'exactly one peer-left per sender on replacement');
  tv2.send(JSON.stringify({ type: 'app-ack', cid: pendingBeforeReplacement.cid, targetConnectionId: senderAConnectionId, phase: 'applied', code: 'applied' }));
  await nextFrame(senderA, frame => frame.type === 'app-ack' && frame.cid === pendingBeforeReplacement.cid, 'old-route ack after TV replacement');
  await waitForLog(log => new RegExp(`"cid":"${pendingBeforeReplacement.cid}"[^\\n]+"traceFound":false`).test(log), 'replacement lifecycle ACK without a stale route trace');

  // A4: a sender's distinct source count is capped (MAX_SOURCES_PER_SENDER=32).
  // Sources up to the cap fan out to the TV; the over-cap advertisement is dropped
  // so a hostile sender cannot flood the roster with ids that persist up to 24 h.
  const floodSender = await connect(fixture('register-sender').frame);
  await nextFrame(floodSender, frame => frame.type === 'registered', 'sender C registered');
  for (let i = 0; i < 32; i++) floodSender.send(JSON.stringify({ type: 'source-info', source: { id: `a4-src-${i}`, name: `s${i}`, online: true } }));
  await nextFrame(tv2, frame => frame.type === 'source-info' && frame.source && frame.source.id === 'a4-src-31', 'the 32nd source (at the cap) is fanned to the TV');
  floodSender.send(JSON.stringify({ type: 'source-info', source: { id: 'a4-src-over', name: 'over', online: true } }));
  await assertNoFrame(tv2, frame => frame.type === 'source-info' && frame.source && frame.source.id === 'a4-src-over', 'the source past the per-sender cap is dropped');
  floodSender.close();

  tv2.close(); senderA.close(); senderB.close();
  console.log('BeanHouse app-control routing contract tests passed');
}

main().then(
  () => { child.kill(); process.exit(0); },
  error => { console.error(error); child.kill(); process.exit(1); }
);
