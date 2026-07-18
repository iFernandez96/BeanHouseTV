'use strict';

// End-to-end smoke test (cycle-7 feature #26): spawns the real server and
// drives the full signaling handshake with a fake TV and two fake senders.
// This is the "should have been caught" safety net for the regression class
// where the wire chain silently breaks:
//   - peer-ready must fan out to the FIRST sender AND to every LATE sender
//     (the every-sender-nudge fix: without it a late phone never gets a hello
//     and its remote panel stays disabled forever),
//   - the TV's app-hello (app version + session boot-id) must relay verbatim
//     to senders,
//   - app-telemetry must relay to ALL senders,
//   - a sender joining while a TV is present must end up with a hello
//     (guards the "telemetry flows but no hello / looks like a legacy app"
//     failure mode),
//   - GET /api/health must reflect the roster the phone self-test relies on.
//
// The fake TV mirrors the shipped widget contract: it re-emits app-hello every
// time the server nudges it with peer-ready {role:'sender'} (the server keeps
// no hello cache, so this nudge is the ONLY way a late sender learns the TV
// speaks the app-control protocol).

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { WebSocket } = require('ws');

const token = 'e2e-smoke-token';
const code = 'DIRECT';
const helloVersion = '9.9.9-e2e';
const helloSession = 'boot-e2e-1';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'beanhouse-e2e-'));
const watchdog = setTimeout(() => { console.error('E2E SMOKE TIMEOUT'); try { child.kill('SIGKILL'); } catch {} process.exit(1); }, 30000);

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.listen(0, '127.0.0.1', () => { const chosen = probe.address().port; probe.close(() => resolve(chosen)); });
    probe.once('error', reject);
  });
}

let child = null, port = 0;

function startServer() {
  child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: {
      ...process.env,
      BEANHOUSE_PORT: String(port),
      BEANHOUSE_HOST: '127.0.0.1',
      BEANHOUSE_SOURCE_TOKEN: token,
      BEANHOUSE_MEDIA_ROOTS: root,
      BEANHOUSE_SOURCE_REGISTRY_FILE: path.join(root, 'source-roots.json'),
      BEANHOUSE_DIAGNOSTICS_DIR: path.join(root, 'diagnostics'),
      BEANHOUSE_PREPARE_DIR: path.join(root, 'prepared'),
      BEANHOUSE_DISCOVERY: '0' // never touch the LAN from a test run
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stderr.on('data', data => process.stderr.write(data));
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Server did not start')), 8000);
    child.stdout.on('data', data => { if (/"event":"server_ready"/.test(String(data))) { clearTimeout(timeout); resolve(); } });
    child.once('exit', exitCode => reject(new Error(`Server exited early (${exitCode})`)));
  });
}

// A test peer: WebSocket + inbox + predicate-based waiting.
function connectPeer(label) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const peer = { label, socket, inbox: [], waiters: [] };
    socket.on('message', raw => {
      const message = JSON.parse(String(raw));
      peer.inbox.push(message);
      for (const waiter of peer.waiters.slice()) {
        const match = peer.inbox.find(waiter.predicate);
        if (match) { peer.waiters.splice(peer.waiters.indexOf(waiter), 1); clearTimeout(waiter.timer); waiter.resolve(match); }
      }
    });
    socket.once('open', () => resolve(peer));
    socket.once('error', reject);
  });
}

// Resolves with the FIRST inbox message matching the predicate (including ones
// that already arrived), or rejects after timeoutMs.
function expectMessage(peer, description, predicate, timeoutMs = 5000) {
  const existing = peer.inbox.find(predicate);
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${peer.label}: timed out waiting for ${description}\ninbox=${JSON.stringify(peer.inbox)}`)), timeoutMs);
    peer.waiters.push({ predicate, resolve, timer });
  });
}

function sendJson(peer, payload) { peer.socket.send(JSON.stringify(payload)); }

async function registerPeer(peer, role) {
  sendJson(peer, { type: 'register', role, code });
  const ack = await expectMessage(peer, 'registered ack', message => message.type === 'registered');
  assert.strictEqual(ack.role, role);
  assert.strictEqual(ack.code, code);
}

function buildHello() {
  return {
    type: 'app-hello',
    protocol: { name: 'beanhouse-app-remote', version: 1, min: 1 },
    app: { name: 'BeanHouseTV', version: helloVersion },
    session: helloSession,
    capabilities: { dpad: true, transport: true, telemetry: ['now-playing', 'av-state'] },
    keymap: { back: 10009, enter: 13, up: 38, down: 40, left: 37, right: 39 }
  };
}

function httpGet(route) {
  return new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${port}${route}`, response => {
      let body = '';
      response.on('data', chunk => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, body }));
    }).on('error', reject);
  });
}

const isHello = message => message.type === 'app-hello';
const isPeerReadyTv = message => message.type === 'peer-ready' && message.role === 'tv';
const telemetryWithSeq = seq => message => message.type === 'app-telemetry' && message.seq === seq;

async function run() {
  port = await freePort();
  await startServer();

  // 1. First sender joins an empty room: registered, but no TV yet.
  const sender1 = await connectPeer('sender1');
  await registerPeer(sender1, 'sender');
  assert.ok(!sender1.inbox.some(isPeerReadyTv), 'no peer-ready before a TV exists');

  // 2. The TV registers. Fake-TV contract: every peer-ready {role:'sender'}
  //    nudge re-emits app-hello, exactly like the shipped widget.
  const tv = await connectPeer('tv');
  tv.socket.on('message', raw => {
    const message = JSON.parse(String(raw));
    if (message.type === 'peer-ready' && message.role === 'sender') sendJson(tv, buildHello());
  });
  await registerPeer(tv, 'tv');

  // 3. Fan-out to the FIRST sender: it learns the TV is there…
  await expectMessage(sender1, 'peer-ready {role:tv}', isPeerReadyTv);
  // …and the TV is nudged, so the hello (version + session) relays to it.
  const hello1 = await expectMessage(sender1, 'relayed app-hello', isHello);
  assert.strictEqual(hello1.app.version, helloVersion, 'app version must relay intact');
  assert.strictEqual(hello1.session, helloSession, 'session boot-id must relay intact');
  assert.strictEqual(hello1.protocol.version, 1, 'protocol block must relay intact');

  // 4. Telemetry relays TV -> sender.
  sendJson(tv, { type: 'app-telemetry', channel: 'now-playing', seq: 1, ts: Date.now(), data: { title: 'Smoke Reel' } });
  const telemetry1 = await expectMessage(sender1, 'app-telemetry seq 1', telemetryWithSeq(1));
  assert.strictEqual(telemetry1.channel, 'now-playing');
  assert.strictEqual(telemetry1.data.title, 'Smoke Reel');

  // 5. A LATE sender joins while the TV is present. The every-sender-nudge fix:
  //    it must get its own peer-ready AND its own hello (not just the first
  //    sender). Without the nudge this peer would see telemetry but never a
  //    hello — the "legacy app" regression class.
  const sender2 = await connectPeer('sender2');
  await registerPeer(sender2, 'sender');
  await expectMessage(sender2, 'peer-ready {role:tv} for the late sender', isPeerReadyTv);
  const hello2 = await expectMessage(sender2, 'app-hello for the late sender', isHello);
  assert.strictEqual(hello2.app.version, helloVersion);
  assert.strictEqual(hello2.session, helloSession);

  // 6. Telemetry now fans out to BOTH senders.
  sendJson(tv, { type: 'app-telemetry', channel: 'av-state', seq: 2, ts: Date.now(), data: { state: 'playing' } });
  await expectMessage(sender1, 'app-telemetry seq 2 (first sender)', telemetryWithSeq(2));
  await expectMessage(sender2, 'app-telemetry seq 2 (late sender)', telemetryWithSeq(2));

  // 7. /api/health reflects the roster the phone self-test reads.
  const forbidden = await httpGet('/api/health');
  assert.strictEqual(forbidden.status, 403, 'health must be token-gated');
  const health = await httpGet(`/api/health?token=${encodeURIComponent(token)}`);
  assert.strictEqual(health.status, 200);
  const report = JSON.parse(health.body);
  assert.strictEqual(report.ok, true);
  assert.strictEqual(report.service, 'beanhouse-sender');
  assert.strictEqual(report.bound.port, port);
  assert.strictEqual(report.discovery.enabled, false, 'discovery disabled via env in tests');
  assert.strictEqual(report.discovery.serviceType, '_beanhouse._tcp');
  const room = report.rooms.find(entry => entry.code === code);
  assert.ok(room, 'DIRECT room present in the health roster');
  assert.strictEqual(room.tvPresent, true);
  assert.strictEqual(room.senderCount, 2);
  assert.strictEqual(room.lastAppHello.appVersion, helloVersion);
  assert.strictEqual(room.lastAppHello.session, helloSession);
  assert.strictEqual(room.lastAppHello.protocolVersion, 1);
  assert.ok(room.telemetry.frames >= 2, 'telemetry frames counted');
  assert.strictEqual(room.telemetry.flowing, true);
  assert.strictEqual(room.telemetry.lastChannel, 'av-state');
  assert.ok(!health.body.includes(token), 'health body must never echo the token');

  // 8. TV drops: senders are told, and health reflects the break in the chain.
  tv.socket.close();
  await expectMessage(sender1, 'peer-left {role:tv} (first sender)', message => message.type === 'peer-left' && message.role === 'tv');
  await expectMessage(sender2, 'peer-left {role:tv} (late sender)', message => message.type === 'peer-left' && message.role === 'tv');
  const afterDrop = JSON.parse((await httpGet(`/api/health?token=${encodeURIComponent(token)}`)).body);
  const droppedRoom = afterDrop.rooms.find(entry => entry.code === code);
  assert.strictEqual(droppedRoom.tvPresent, false, 'health must show the TV is gone');
  assert.strictEqual(droppedRoom.senderCount, 2);

  sender1.socket.close();
  sender2.socket.close();
  console.log('e2e smoke tests passed');
}

run().then(() => {
  clearTimeout(watchdog);
  child.kill('SIGTERM');
  const forceExit = setTimeout(() => process.exit(0), 3000);
  forceExit.unref();
  child.once('exit', () => process.exit(0));
}).catch(error => {
  console.error(error);
  if (child) try { child.kill('SIGKILL'); } catch {}
  process.exit(1);
});
