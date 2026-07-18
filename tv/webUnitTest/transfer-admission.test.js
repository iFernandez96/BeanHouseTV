const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

function makeElement() {
  const named = {};
  const element = {
    innerHTML: '', textContent: '', hidden: false, dataset: {}, style: {},
    children: [], parentNode: null,
    classList: { add() {}, remove() {}, toggle() { return true; }, contains() { return false; } },
    setAttribute() {}, focus() {}, blur() {}, addEventListener() {},
    appendChild(child) { child.parentNode = element; element.children.push(child); return child; },
    removeChild(child) { element.children = element.children.filter(item => item !== child); child.parentNode = null; },
    insertBefore(child) { return element.appendChild(child); },
    querySelector(selector) {
      if (selector === 'b' || selector === 'small') return named[selector] || (named[selector] = makeElement());
      return null;
    },
    querySelectorAll() { return []; },
    matches() { return false; },
    scrollIntoView() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 40 }; }
  };
  return element;
}

function createHarness(options = {}) {
  const elements = {
    page: makeElement(), 'page-title': makeElement(), kicker: makeElement(),
    'modal-root': makeElement(), 'receiver-pill': makeElement(),
    'transfer-pill': makeElement(), 'toast-root': makeElement()
  };
  elements.page.querySelector = () => makeElement();
  const body = makeElement();
  const storage = new Map(Object.entries(Object.assign({
    'beanhouse:desktop-base-url': 'https://sender.example.test:8787',
    'beanhouse:connection-key': 'placeholder-key-1234'
  }, options.initialStorage || {})));
  const sent = [];
  const downloads = [];
  const listeners = new Map();
  const storageCallbacks = [];
  const storageListCallbacks = [];
  const timers = [];
  const virtualFiles = new Map();
  const directSent = [];
  let deferStorage = false;
  let nextDownloadId = 1;
  let socket;

  function WebSocket() {
    socket = this;
    this.readyState = 1;
    this.send = raw => sent.push(JSON.parse(raw));
  }
  WebSocket.OPEN = 1;

  const context = {
    console, Date, Math, JSON, Promise, Array, Object, String, Number, Error,
    Uint8Array, ArrayBuffer, Map, Set, isFinite, parseInt, encodeURIComponent,
    localStorage: {
      getItem: key => storage.has(key) ? storage.get(key) : null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: key => storage.delete(key)
    },
    document: {
      body, activeElement: null,
      getElementById: id => elements[id] || null,
      querySelectorAll: () => [], querySelector: () => makeElement(),
      createElement: () => makeElement(), addEventListener() {}
    },
    window: { addEventListener() {}, console, BeanHouseMediaParity: require('../js/media-parity.js') },
    WebSocket,
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve([]) }),
    XMLHttpRequest: function () {},
    setInterval: () => 1, clearInterval() {},
    setTimeout: (fn, delay = 0) => { const timer = { fn, delay: Number(delay) || 0, canceled: false }; timers.push(timer); return timer; },
    clearTimeout(timer) { if (timer) timer.canceled = true; },
    RTCPeerConnection: function () {},
    tizen: {
      systeminfo: {
        getPropertyValue(name, success) {
          if (deferStorage) storageCallbacks.push(success);
          else success({ units: options.units || [{ type: 'INTERNAL', availableCapacity: 1024 * 1024 * 1024 }] });
        }
      },
      filesystem: {
        listStorages(success) { if (options.deferInitialStorageList && !storageListCallbacks.length) storageListCallbacks.push(success); else success(options.storages || []); },
        resolve(path, success, failure) { if (virtualFiles.has(path)) success({ fileSize: virtualFiles.get(path).length, fullPath: path }); else if (path === 'videos' || !/\.part$/.test(path)) success({ listFiles(done) { done([]); } }); else if (failure) failure({ name: 'NotFoundError' }); },
        openFile(path, mode) {
          if (mode === 'w') virtualFiles.set(path, new Uint8Array());
          if (mode === 'rw' && !virtualFiles.has(path)) throw new Error('Not found');
          if (mode === 'r' && !virtualFiles.has(path)) throw new Error('Not found');
          let position = 0;
          return {
            seek(offset) { position = Number(offset); return position; },
            writeData(value) { const bytes=value instanceof Uint8Array?value:new Uint8Array(value),old=virtualFiles.get(path)||new Uint8Array(),next=new Uint8Array(Math.max(old.length,position+bytes.length));next.set(old);next.set(bytes,position);position+=bytes.length;virtualFiles.set(path,next); },
            readData(size) { const bytes=virtualFiles.get(path)||new Uint8Array(),value=bytes.slice(position,position+Number(size));position+=value.length;return value; },
            readDataNonBlocking(success, failure, size) { try { success(this.readData(size)); } catch (error) { failure(error); } },
            flush() {}, close() {}
          };
        },
        deleteFile(path, success) { virtualFiles.delete(path); if(success)success(); },
        rename(path, name, success, failure) { if(!virtualFiles.has(path)){if(failure)failure(new Error('Not found'));return;}const target=path.split('/').slice(0,-1).concat(name).join('/');virtualFiles.set(target,virtualFiles.get(path));virtualFiles.delete(path);if(success)success(options.renameReturnsPath === false ? undefined : target); },
        addStorageStateChangeListener() {},
        toURI(path) { return path; }
      },
      download: {
        start(request) { const id = nextDownloadId++; downloads.push({ id, request }); return id; },
        setListener(id, listener) { listeners.set(id, listener); },
        cancel() {}, pause() {}, resume() {}, getState() { return 'FAILED'; }
      },
      DownloadRequest: function (url, destination, name) { this.url = url; this.destination = destination; this.name = name; },
      tvinputdevice: { registerKey() {} },
      content: {}
    },
    webapis: { avplay: {} }
  };
  context.window.window = context.window;
  vm.createContext(context);
  const appSource = fs.readFileSync(require.resolve('../js/app.js'), 'utf8').replace(
    /\}\)\(\);\s*$/,
    "window.__directTransferTestHooks={beginFile:beginFile,writeChunk:writeChunk,finishFile:finishFile,pauseDirectTransfer:pauseDirectTransfer,cancelLegacyTransfer:cancelLegacyTransfer,readStorage:readStorage,snapshot:function(){return{library:library,transferHistory:transferHistory,transferQueue:transferQueue,logQueue:logQueue,networkDiagnostic:networkDiagnostic};},setChannel:function(value){channel=value;}};})();"
  );
  vm.runInContext(appSource, context, { filename: 'app.js' });
  for (let index = 0; index < timers.length;) {
    const timer = timers[index];
    if (timer.delay > 1000) { index += 1; continue; }
    timers.splice(index, 1);
    if (!timer.canceled) timer.fn();
  }
  deferStorage = true;
  context.createTvThumbnail = function () {};
  context.window.__directTransferTestHooks.setChannel({ readyState: 'open', send(raw) { directSent.push(JSON.parse(raw)); } });

  return {
    sent, directSent, downloads, listeners, storageCallbacks, storageListCallbacks, virtualFiles,
    flushTimers(maxDelay = 1000) {
      let guard = 100;
      while (timers.some(timer => !timer.canceled && timer.delay <= maxDelay) && guard-- > 0) {
        const index = timers.findIndex(timer => !timer.canceled && timer.delay <= maxDelay);
        const timer = timers.splice(index, 1)[0];
        timer.fn();
      }
      assert(guard > 0, 'timer queue did not settle');
    },
    offer(id, size = 100) {
      socket.onmessage({ data: JSON.stringify({ type: 'http-offer', transferId: id, name: id + '.mp4', size, url: 'http://phone/' + id }) });
    },
    preflight(id, size = 100) {
      socket.onmessage({ data: JSON.stringify({ type: 'transfer-preflight', transferId: id, name: id + '.mp4', size }) });
    },
    beginDirect(meta) { context.window.__directTransferTestHooks.beginFile(meta); },
    directChunk(bytes) { context.window.__directTransferTestHooks.writeChunk(bytes); },
    endDirect(meta) { context.window.__directTransferTestHooks.finishFile(meta); },
    pauseDirect() { context.window.__directTransferTestHooks.pauseDirectTransfer('test disconnect'); },
    cancelDirect(id) { context.window.__directTransferTestHooks.cancelLegacyTransfer({ transferId: id }); },
    readStorage(done) { context.window.__directTransferTestHooks.readStorage(done); },
    snapshot() { return context.window.__directTransferTestHooks.snapshot(); },
    advertise(source) {
      socket.onmessage({ data: JSON.stringify({ type: 'source-info', source }) });
    },
    stored(key) { return storage.get(key); },
    cancel(id) {
      socket.onmessage({ data: JSON.stringify({ type: 'transfer-control', transferId: id, action: 'cancel' }) });
    },
    releaseStorage(index = 0, free = 1024 * 1024 * 1024, type = 'INTERNAL', name = '', units = null) {
      const callback = storageCallbacks[index];
      assert(callback, 'expected a pending storage callback');
      storageCallbacks.splice(index, 1);
      callback({ units: units || [{ type, name, availableCapacity: free }] });
    },
    releaseStorageList(index = 0) {
      const callback = storageListCallbacks[index];
      assert(callback, 'expected a pending storage-list callback');
      storageListCallbacks.splice(index, 1);
      callback(options.storages || []);
    }
  };
}

// Valid JSON with the wrong persisted types is repaired before startup
// consumers call array methods, and an orphaned running diagnostic becomes an
// honest interrupted result rather than a permanently disabled control.
{
  const h = createHarness({ initialStorage: {
    'beanhouse:library': '{}',
    'beanhouse:transfer-history': '"broken"',
    'beanhouse:transfer-queue': '{}',
    'beanhouse:diagnostics': '{}',
    'beanhouse:remote-playback-state': '[]',
    'beanhouse:diagnostic-health': '[]',
    'beanhouse:network-diagnostic': JSON.stringify({ state: 'running', route: 'http://old', startedAt: 1 })
  }});
  const snapshot = h.snapshot();
  assert(Array.isArray(snapshot.library));
  assert(Array.isArray(snapshot.transferHistory));
  assert(Array.isArray(snapshot.transferQueue));
  assert(Array.isArray(snapshot.logQueue));
  assert.strictEqual(snapshot.networkDiagnostic.state, 'error');
  assert.match(snapshot.networkDiagnostic.error, /interrupted/i);
}

// Overlapping inventory requests are serialized and coalesced. Their callers
// do not resume, and queued transfer admission cannot run, until the newest
// requested inventory has completed.
{
  const h = createHarness();
  const completed = [];
  h.readStorage(() => completed.push('first'));
  h.readStorage(() => completed.push('second'));
  assert.strictEqual(h.storageCallbacks.length, 1);
  h.releaseStorage();
  assert.deepStrictEqual(completed, []);
  assert.strictEqual(h.storageCallbacks.length, 1, 'the coalesced newest inventory should start after the first result');
  h.releaseStorage();
  assert.deepStrictEqual(completed, ['first', 'second']);
}

// Distinct Android ids coexist in the TV registry; the legacy `phone` id is
// still accepted through the same generic path.
{
  const h = createHarness();
  h.advertise({ id: 'android-a', name: 'Phone A', type: 'phone', online: true });
  h.advertise({ id: 'android-b', name: 'Phone B', type: 'phone', online: true });
  const devices = JSON.parse(h.stored('beanhouse:source-devices'));
  assert.strictEqual(devices['android-a'].name, 'Phone A');
  assert.strictEqual(devices['android-b'].name, 'Phone B');
}

// Preflight checks storage without starting a download and returns the exact
// free/required byte contract consumed by Android before hashing begins.
{
  const h = createHarness();
  h.preflight('P', 128 * 1024 * 1024);
  assert.strictEqual(h.storageCallbacks.length, 1);
  assert.strictEqual(h.downloads.length, 0);
  h.releaseStorage(0, 256 * 1024 * 1024);
  const result = h.sent.find(message => message.type === 'transfer-preflight-result' && message.transferId === 'P');
  assert(result);
  assert.strictEqual(result.accepted, true);
  assert.strictEqual(result.freeBytes, 256 * 1024 * 1024);
  assert.strictEqual(result.requiredBytes, 192 * 1024 * 1024);
  assert.strictEqual(h.downloads.length, 0);
}

{
  const h = createHarness();
  h.preflight('P-full', 128 * 1024 * 1024);
  h.releaseStorage(0, 150 * 1024 * 1024);
  const result = h.sent.find(message => message.type === 'transfer-preflight-result' && message.transferId === 'P-full');
  assert.strictEqual(result.accepted, false);
  assert.ok(result.message.includes('enough'));
  assert.strictEqual(h.downloads.length, 0);
}

function states(harness, id, state) {
  return harness.sent.filter(message => message.type === 'transfer-status' && message.transferId === id && message.state === state);
}

// Restored USB work remains durably queued until asynchronous storage
// discovery confirms that its locked destination is mounted.
{
  const root = 'removable_startup';
  const restored = [{ transferId: 'RESTORED', name: 'Restored.mkv', size: 1024, url: 'http://phone/restored', destination: root, lockedDestination: true, queuedAt: 1 }];
  const h = createHarness({
    initialStorage: {
      'beanhouse:transfer-destination': root,
      'beanhouse:transfer-queue': JSON.stringify(restored)
    },
    units: [
      { type: 'INTERNAL', availableCapacity: 1024 * 1024 * 1024 },
      { type: 'USB', name: root, availableCapacity: 2 * 1024 * 1024 * 1024 }
    ],
    storages: [{ type: 'EXTERNAL', label: root, state: 'MOUNTED' }],
    deferInitialStorageList: true
  });
  assert.strictEqual(JSON.parse(h.stored('beanhouse:transfer-queue')).length, 1);
  assert.strictEqual(h.downloads.length, 0);
  h.releaseStorageList();
  assert.strictEqual(h.storageCallbacks.length, 1);
  h.releaseStorage(0, 2 * 1024 * 1024 * 1024, 'USB', root);
  assert.strictEqual(h.downloads.length, 1);
  assert.strictEqual(h.downloads[0].request.destination, root);
}

// Protocol v2 persists only flushed bytes, reopens the hidden partial with a
// seek, and verifies the final sender digest before exposing the library file.
{
  const crypto = require('crypto');
  const h = createHarness(), id = '00112233445566778899aabbccddeeff', fingerprint = 'a'.repeat(64);
  const first = new Uint8Array(1024 * 1024); first.fill(7);
  const second = new Uint8Array(1024 * 1024); second.fill(9);
  const meta = { protocolVersion: 2, transferId: id, fingerprint, name: 'Resume.mkv', size: first.length + second.length, lastModified: 10 };
  h.beginDirect(meta); h.releaseStorage();
  assert.strictEqual(h.directSent.find(message => message.type === 'receiver-ready').offset, 0);
  h.directChunk(first); h.pauseDirect();
  const partial = JSON.parse(h.stored('beanhouse:direct-partials'))[id];
  assert.strictEqual(partial.received, first.length);
  assert.strictEqual(h.virtualFiles.get(partial.path).length, first.length);

  h.beginDirect(meta); h.releaseStorage();
  h.flushTimers(); // resume hashes the saved prefix before replying receiver-ready
  const resumed = h.directSent.filter(message => message.type === 'receiver-ready').pop();
  assert.strictEqual(resumed.offset, first.length);
  assert.strictEqual(resumed.resumed, true);
  h.directChunk(second);
  const digest = crypto.createHash('sha256').update(first).update(second).digest('hex');
  h.endDirect({ protocolVersion: 2, transferId: id, fingerprint, size: meta.size, sha256: digest });
  h.flushTimers();
  const stored = h.directSent.find(message => message.type === 'stored' && message.transferId === id);
  assert.strictEqual(stored.sha256, digest);
  assert.strictEqual(h.virtualFiles.has('videos/Resume.mkv'), true);
  assert.strictEqual(JSON.parse(h.stored('beanhouse:library'))[0].source, 'Internal');
  assert.strictEqual(JSON.parse(h.stored('beanhouse:direct-partials'))[id], undefined);
  const directHistory = JSON.parse(h.stored('beanhouse:transfer-history'))[0];
  assert.strictEqual(directHistory.state, 'Completed');
  assert.match(directHistory.message, /SHA-256/i);
}

// Legacy direct delivery still exposes a terminal history record and is never
// an opaque success path, even though its verification guarantee is size-only.
{
  const h = createHarness();
  const bytes = new Uint8Array(64); bytes.fill(3);
  h.beginDirect({ name: 'Legacy.mp4', size: bytes.length });
  h.releaseStorage();
  h.directChunk(bytes);
  h.endDirect({});
  const history = JSON.parse(h.stored('beanhouse:transfer-history'))[0];
  assert.strictEqual(history.state, 'Completed');
  assert.match(history.message, /size/i);
  assert.strictEqual(h.virtualFiles.has('videos/Legacy.mp4'), true);
}

// Legacy direct completion derives media identity and the terminal envelope
// from its locked USB destination rather than silently labeling it Internal.
{
  const root = 'removable_legacy';
  const h = createHarness({
    initialStorage: { 'beanhouse:transfer-destination': root },
    units: [
      { type: 'INTERNAL', availableCapacity: 1024 * 1024 * 1024 },
      { type: 'USB', name: root, availableCapacity: 2 * 1024 * 1024 * 1024 }
    ],
    storages: [{ type: 'EXTERNAL', label: root, state: 'MOUNTED' }]
  });
  const bytes = new Uint8Array(64); bytes.fill(4);
  h.beginDirect({ name: 'Legacy USB.mkv', size: bytes.length });
  h.releaseStorage(0, 2 * 1024 * 1024 * 1024, 'USB', root);
  h.directChunk(bytes);
  h.endDirect({});
  const library = JSON.parse(h.stored('beanhouse:library'));
  const stored = h.directSent.filter(message => message.type === 'stored').pop();
  assert.strictEqual(library[0].path, root + '/Legacy USB.mkv');
  assert.strictEqual(library[0].source, root);
  assert.strictEqual(stored.destination, root);
  assert.strictEqual(stored.path, root + '/Legacy USB.mkv');
}

// Allocation probes the actual destination root, so an unindexed file is
// never truncated or replaced by a new delivery.
{
  const h = createHarness(), id = 'abcdefabcdefabcdefabcdefabcdefab';
  h.virtualFiles.set('videos/Collision.mkv', new Uint8Array([1, 2, 3]));
  h.beginDirect({ protocolVersion: 2, transferId: id, fingerprint: 'd'.repeat(64), name: 'Collision.mkv', size: 1024 });
  h.releaseStorage();
  const ready = h.directSent.find(message => message.type === 'receiver-ready' && message.transferId === id);
  assert.strictEqual(ready.name, 'Collision (2).mkv');
  h.cancelDirect(id);
}

// A user-selected mounted USB root receives resumable direct partials and the
// receiver advertises that exact destination instead of silently falling back.
{
  const root = 'removable_usb1';
  const h = createHarness({
    initialStorage: { 'beanhouse:transfer-destination': root },
    renameReturnsPath: false,
    units: [
      { type: 'INTERNAL', availableCapacity: 1024 * 1024 * 1024 },
      { type: 'USB', name: root, availableCapacity: 2 * 1024 * 1024 * 1024 }
    ],
    storages: [{ type: 'EXTERNAL', label: root, state: 'MOUNTED' }]
  });
  h.virtualFiles.set('videos/USB.mkv', new Uint8Array([7]));
  const id = 'ffeeddccbbaa99887766554433221100';
  h.beginDirect({ protocolVersion: 2, transferId: id, fingerprint: 'b'.repeat(64), name: 'USB.mkv', size: 1024 });
  h.releaseStorage(0, 2 * 1024 * 1024 * 1024, 'USB', root);
  const ready = h.directSent.find(message => message.type === 'receiver-ready' && message.transferId === id);
  const partial = JSON.parse(h.stored('beanhouse:direct-partials'))[id];
  assert.strictEqual(ready.destination, root);
  assert.strictEqual(ready.name, 'USB.mkv', 'same name on another storage root is allowed');
  assert.ok(partial.path.startsWith(root + '/.beanhouse-'));
  const bytes = new Uint8Array(1024); bytes.fill(11);
  h.directChunk(bytes);
  const digest = require('crypto').createHash('sha256').update(bytes).digest('hex');
  h.endDirect({ protocolVersion: 2, transferId: id, fingerprint: 'b'.repeat(64), size: bytes.length, sha256: digest });
  h.flushTimers();
  const saved = JSON.parse(h.stored('beanhouse:library'))[0];
  assert.strictEqual(saved.path, root + '/USB.mkv');
  assert.strictEqual(saved.source, root);
}

// Multiple unmatched external capacity units are ambiguous. The receiver
// fails closed instead of borrowing another drive's capacity measurement.
{
  const root = 'removable_selected';
  const units = [
    { type: 'INTERNAL', availableCapacity: 1024 * 1024 * 1024 },
    { type: 'USB', name: 'USB A', availableCapacity: 128 * 1024 * 1024 },
    { type: 'USB', name: 'USB B', availableCapacity: 4 * 1024 * 1024 * 1024 }
  ];
  const h = createHarness({
    initialStorage: { 'beanhouse:transfer-destination': root },
    units,
    storages: [{ type: 'EXTERNAL', label: root, state: 'MOUNTED' }]
  });
  const id = '11223344556677889900aabbccddeeff';
  h.beginDirect({ protocolVersion: 2, transferId: id, fingerprint: 'c'.repeat(64), name: 'Ambiguous.mkv', size: 1024 });
  h.releaseStorage(0, 0, 'USB', '', units);
  assert.strictEqual(h.directSent.some(message => message.type === 'receiver-ready' && message.transferId === id), false);
  assert.ok(h.directSent.some(message => message.type === 'transfer-error' && /unavailable/i.test(message.message)));
}

// Reusing a stable id with different metadata is rejected; explicit cancel
// removes the durable partial rather than leaving hidden storage behind.
{
  const h = createHarness(), id = 'ffeeddccbbaa99887766554433221100', fingerprint = 'b'.repeat(64);
  const meta = { protocolVersion: 2, transferId: id, fingerprint, name: 'Cancel.mp4', size: 2 * 1024 * 1024 };
  h.beginDirect(meta); h.releaseStorage(); h.directChunk(new Uint8Array(1024 * 1024)); h.pauseDirect();
  h.beginDirect({ ...meta, fingerprint: 'c'.repeat(64) });
  assert(h.directSent.some(message => message.type === 'resume-rejected' && message.transferId === id));
  const record = JSON.parse(h.stored('beanhouse:direct-partials'))[id];
  h.cancelDirect(id);
  assert.strictEqual(h.virtualFiles.has(record.path), false);
  const canceledHistory = JSON.parse(h.stored('beanhouse:transfer-history'))[0];
  assert.strictEqual(canceledHistory.state, 'Canceled');
  assert.match(canceledHistory.message, /checkpoint/i);
}

// A owns the admission slot. B and C must queue without starting another
// storage lookup, then advance one at a time after terminal callbacks.
{
  const h = createHarness();
  h.offer('A'); h.offer('B'); h.offer('C');
  assert.strictEqual(h.storageCallbacks.length, 1);
  assert.strictEqual(h.downloads.length, 0);
  assert.strictEqual(states(h, 'B', 'queued').length > 0, true);
  assert.strictEqual(states(h, 'C', 'queued').length > 0, true);

  h.releaseStorage();
  assert.deepStrictEqual(h.downloads.map(item => item.request.url), ['http://phone/A']);
  assert.strictEqual(states(h, 'A', 'accepted').length, 1);
  assert.strictEqual(states(h, 'B', 'accepted').length, 0);

  h.listeners.get(1).onfailed(1, { name: 'NetworkError' });
  h.flushTimers();
  const failedHistory = JSON.parse(h.stored('beanhouse:transfer-history'))[0];
  assert.strictEqual(failedHistory.state, 'Failed');
  assert.strictEqual(failedHistory.retryMeta.url, 'http://phone/A');
  assert.match(failedHistory.message, /NetworkError|Download failed/i);
  assert.strictEqual(h.storageCallbacks.length, 1);
  assert.strictEqual(h.downloads.length, 1);
  h.releaseStorage();
  assert.deepStrictEqual(h.downloads.map(item => item.request.url), ['http://phone/A', 'http://phone/B']);
  assert.strictEqual(states(h, 'B', 'accepted').length, 1);
}

// Cancel A while its async capacity lookup is outstanding. Its stale callback
// must not start anything; queued B becomes the sole admitted transfer.
{
  const h = createHarness();
  h.offer('A'); h.offer('B');
  h.cancel('A');
  h.flushTimers();
  assert.strictEqual(states(h, 'A', 'canceled').length, 1);
  assert.strictEqual(h.storageCallbacks.length, 2);
  h.releaseStorage(0); // stale A callback
  assert.strictEqual(h.downloads.length, 0);
  h.releaseStorage(0); // current B callback
  assert.deepStrictEqual(h.downloads.map(item => item.request.url), ['http://phone/B']);
  assert.strictEqual(states(h, 'B', 'accepted').length, 1);
}

console.log('BeanHouseTV atomic transfer admission tests passed');
