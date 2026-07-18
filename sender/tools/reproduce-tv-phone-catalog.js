'use strict';

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { WebSocket } = require('ws');

const ROOM_CODE = 'CATLG7';
const PHONE_PORT = 8790;
// The captured failing TV 0.7.0 request had no correlation parameter. The
// corrected request adds request_id without changing authentication: both
// direct phone catalog GETs deliberately carry no token, cookie, or auth header.
const CAPTURED_CATALOG_QUERY = 'offset=0&limit=60&media=all&sort=modified&order=desc';
const CATALOG_QUERY = `${CAPTURED_CATALOG_QUERY}&request_id=catalog-local-repro`;

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const selected = probe.address().port;
      probe.close(error => error ? reject(error) : resolve(selected));
    });
  });
}

function listen(server, port, host) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => { server.off('error', reject); resolve(); });
  });
}

function closeServer(server) {
  return new Promise(resolve => {
    if (!server.listening) { resolve(); return; }
    server.close(() => resolve());
  });
}

function connectPeer(port, label) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const peer = { label, socket, inbox: [], waiters: [] };
    socket.on('message', raw => {
      const message = JSON.parse(String(raw));
      peer.inbox.push(message);
      for (const waiter of peer.waiters.slice()) {
        if (!waiter.predicate(message)) continue;
        peer.waiters.splice(peer.waiters.indexOf(waiter), 1);
        clearTimeout(waiter.timer);
        waiter.resolve(message);
      }
    });
    socket.once('open', () => resolve(peer));
    socket.once('error', reject);
  });
}

function nextMessage(peer, description, predicate, timeoutMs = 5000) {
  const existing = peer.inbox.find(predicate);
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      peer.waiters = peer.waiters.filter(waiter => waiter.timer !== timer);
      reject(new Error(`${peer.label}: timed out waiting for ${description}`));
    }, timeoutMs);
    peer.waiters.push({ predicate, resolve, timer });
  });
}

async function register(peer, role) {
  peer.socket.send(JSON.stringify({ type: 'register', role, code: ROOM_CODE }));
  const message = await nextMessage(peer, `${role} registration`, item => item.type === 'registered');
  assert.deepStrictEqual({ role: message.role, code: message.code }, { role, code: ROOM_CODE });
}

function exactCatalogGet(rawUrl, expectedQuery, timeoutMs = 1500) {
  const url = new URL(rawUrl);
  assert.strictEqual(url.pathname, '/source/catalog');
  assert.strictEqual(url.search.slice(1), expectedQuery);
  assert.strictEqual(url.searchParams.has('token'), false, 'the TV-to-phone catalog request is deliberately unauthenticated');
  return new Promise((resolve, reject) => {
    const request = http.get(url, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    request.setTimeout(timeoutMs, () => request.destroy(Object.assign(new Error('Catalog request timed out'), { code: 'ETIMEDOUT' })));
    request.once('error', reject);
  });
}

function waitForSender(child, output) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Isolated sender did not start')), 8000);
    const inspect = chunk => {
      output.push(String(chunk));
      if (!/"event":"server_ready"/.test(String(chunk))) return;
      clearTimeout(timer);
      resolve();
    };
    child.stdout.on('data', inspect);
    child.stderr.on('data', chunk => output.push(String(chunk)));
    child.once('exit', code => {
      clearTimeout(timer);
      reject(new Error(`Isolated sender exited before readiness (${code})`));
    });
  });
}

function stopChild(child) {
  return new Promise(resolve => {
    if (!child || child.exitCode != null) { resolve(); return; }
    const force = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} }, 5000);
    child.once('exit', () => { clearTimeout(force); resolve(); });
    child.kill('SIGTERM');
  });
}

async function run() {
  const senderPort = await freePort();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'beanhouse-phone-route-repro-'));
  const diagnosticsDir = path.join(root, 'diagnostics');
  const diagnosticsName = 'reproducer.jsonl';
  const diagnosticsFile = path.join(diagnosticsDir, diagnosticsName);
  const senderOutput = [];
  const phoneRequests = [];
  let sender = null;
  let phone = null;
  let tv = null;

  const phoneServer = http.createServer((request, response) => {
    const parsed = new URL(request.url, 'http://127.0.0.1');
    phoneRequests.push({
      method: request.method,
      path: parsed.pathname,
      query: parsed.search.slice(1),
      authorizationPresent: !!request.headers.authorization,
      cookiePresent: !!request.headers.cookie
    });
    response.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify({ path: '', entries: [], total: 0, offset: 0, limit: 60, hasMore: false }));
  });

  try {
    await listen(phoneServer, PHONE_PORT, '127.0.0.1');
    sender = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
      env: {
        ...process.env,
        BEANHOUSE_PORT: String(senderPort),
        BEANHOUSE_HOST: '127.0.0.1',
        BEANHOUSE_SOURCE_TOKEN: 'isolated-reproducer-token',
        BEANHOUSE_MEDIA_ROOTS: root,
        BEANHOUSE_SOURCE_REGISTRY_FILE: path.join(root, 'source-roots.json'),
        BEANHOUSE_DIAGNOSTICS_DIR: diagnosticsDir,
        BEANHOUSE_DIAGNOSTICS_NAME: diagnosticsName,
        BEANHOUSE_PREPARE_DIR: path.join(root, 'prepared'),
        BEANHOUSE_DISCOVERY: '0'
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    await waitForSender(sender, senderOutput);

    phone = await connectPeer(senderPort, 'phone');
    await register(phone, 'sender');
    tv = await connectPeer(senderPort, 'tv');
    await register(tv, 'tv');

    const advertisedCatalogUrl = 'http://127.0.0.2:8790/source/catalog';
    const firstRosterEntry = nextMessage(tv, 'initial phone source', message => message.type === 'source-info' && message.source && message.source.id === 'repro-phone');
    phone.socket.send(JSON.stringify({
      type: 'source-info',
      source: { id: 'repro-phone', name: 'Reproducer Phone', type: 'phone', online: true, available: true, catalogUrl: advertisedCatalogUrl }
    }));
    const initialSource = (await firstRosterEntry).source;

    let oldRouteFailure = null;
    try { await exactCatalogGet(`${advertisedCatalogUrl}?${CAPTURED_CATALOG_QUERY}`, CAPTURED_CATALOG_QUERY, 500); }
    catch (error) { oldRouteFailure = error.code || error.name; }
    assert.ok(oldRouteFailure, 'the mismatched advertised host must reproduce the direct catalog failure');

    phone.inbox.length = 0;
    tv.inbox.length = 0;
    tv.socket.send(JSON.stringify({ type: 'source-request', requestId: 'catalog-roster-repro' }));
    await nextMessage(phone, 'authenticated source roster request', message => message.type === 'source-request' && message.requestId === 'catalog-roster-repro');
    const rosterFrame = await nextMessage(tv, 'reconciled roster source', message => message.type === 'source-info' && message.source && message.source.id === 'repro-phone');
    assert.strictEqual(rosterFrame.source.catalogUrl, initialSource.catalogUrl);
    assert.strictEqual(rosterFrame.source.catalogUrl, 'http://127.0.0.1:8790/source/catalog');

    const catalogResponse = await exactCatalogGet(`${rosterFrame.source.catalogUrl}?${CATALOG_QUERY}`, CATALOG_QUERY);
    assert.strictEqual(catalogResponse.status, 200);
    assert.strictEqual(JSON.parse(catalogResponse.body).total, 0);
    assert.deepStrictEqual(phoneRequests, [{
      method: 'GET',
      path: '/source/catalog',
      query: CATALOG_QUERY,
      authorizationPresent: false,
      cookiePresent: false
    }]);

    await stopChild(sender);
    sender = null;
    const diagnosticEvents = fs.readFileSync(diagnosticsFile, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
    const routeEvent = diagnosticEvents.find(event => event.event === 'phone_catalog_route_evaluated' && event.outcome === 'reconciled');
    assert.ok(routeEvent, `phase telemetry records the route decision; events=${diagnosticEvents.map(event => event.event).join(',')}`);
    assert.deepStrictEqual({ phase: routeEvent.phase, outcome: routeEvent.outcome, reason: routeEvent.reason, advertisedAddressClass: routeEvent.advertisedAddressClass, observedAddressClass: routeEvent.observedAddressClass, hostMatched: routeEvent.hostMatched }, {
      phase: 'source_registration', outcome: 'reconciled', reason: 'peer_mismatch', advertisedAddressClass: 'loopback', observedAddressClass: 'loopback', hostMatched: false
    });
    assert.ok(!JSON.stringify(routeEvent.details).includes('127.0.0.1'));
    assert.ok(!JSON.stringify(routeEvent.details).includes('/source/catalog'));

    return {
      isolated: true,
      senderPort,
      roomRegistration: 'passed',
      sourceRosterRouting: 'passed',
      oldAdvertisedRoute: `failed:${oldRouteFailure}`,
      reconciledRoute: 'passed',
      catalogAuthentication: 'none-as-designed',
      capturedCatalogQuery: CAPTURED_CATALOG_QUERY,
      catalogQuery: CATALOG_QUERY,
      telemetryOutcome: routeEvent.outcome
    };
  } finally {
    if (phone) try { phone.socket.close(); } catch {}
    if (tv) try { tv.socket.close(); } catch {}
    await stopChild(sender);
    await closeServer(phoneServer);
    fs.rmSync(root, { recursive: true, force: true });
  }
}

if (require.main === module) {
  run().then(result => console.log(JSON.stringify(result, null, 2)), error => { console.error(error); process.exitCode = 1; });
}

module.exports = { CAPTURED_CATALOG_QUERY, CATALOG_QUERY, run };
