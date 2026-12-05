'use strict';

const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const source = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');

assert(source.includes("sourceDevicesById=loadJson('beanhouse:source-devices',{})"));
assert(source.includes("legacyPhoneSource=loadJson('beanhouse:phone-source',null)"), 'legacy phone id must migrate');
assert(source.includes('sourceDevicesById[id]=source'));
assert(source.includes('function mergeSourceDevices(items)'));
assert(source.includes("if(msg.type==='peer-left'){var departed=msg.senderConnectionId||'';if(closePeer(departed"));
assert(source.includes("current.onclose=function(){recoverPeerTransport(senderId,'data channel closed');}"));
assert(source.includes("current.onerror=function(){recoverPeerTransport(senderId,'data channel error');}"));
assert(source.includes('String(senderConnectionId)!==String(activeSignalSenderId)'));
assert(source.includes("diagnosticHealth=loadJson('beanhouse:diagnostic-health'"));
assert(source.includes('diagnosticHealth.lastSuccess=Date.now()'));
assert(source.includes('diagnosticHealth.lastFailure=Date.now()'));
assert(source.includes('diagnosticHealth.dropped+='));
assert(source.includes("if(msg.type==='transfer-preflight')checkTransferPreflight(msg)"));
assert(source.includes("payload.type='transfer-preflight-result'"));

function functionSource(name) {
  const match = source.match(new RegExp('  function ' + name + '\\([^\\n]+'));
  assert(match, 'expected ' + name + ' in TV source');
  return match[0];
}

// API snapshots override stale cached state while retaining cached fields that
// the fresh endpoint omitted. Cached-only devices remain available as history.
{
  const stored = {};
  const context = {
    plainObject(value) { return !!value && typeof value === 'object' && !Array.isArray(value); },
    sourceDevicesById: {
      phone: { id: 'phone', name: 'Cached phone', online: false, available: true, catalogUrl: 'http://cached/catalog' },
      retired: { id: 'retired', name: 'Retired phone', online: false }
    },
    localStorage: { setItem(key, value) { stored[key] = value; } },
    safeStoreJson(key, value) { stored[key] = JSON.stringify(value); return true; }
  };
  vm.runInNewContext([
    functionSource('sourceDeviceList'),
    functionSource('prunedSourceDevices'),
    functionSource('sourceSeenStamp'),
    functionSource('persistSourceDevices'),
    functionSource('mergeSourceDeviceState'),
    functionSource('mergeSourceDevices'),
    functionSource('acceptSourceDeviceSnapshot'),
    'this.hooks={mergeSourceDevices:mergeSourceDevices,acceptSourceDeviceSnapshot:acceptSourceDeviceSnapshot};'
  ].join('\n'), context);

  const merged = context.hooks.mergeSourceDevices([{ id: 'phone', name: 'Fresh phone', online: true, status: 'ready' }]);
  const phone = merged.find(item => item.id === 'phone');
  assert.strictEqual(phone.name, 'Fresh phone');
  assert.strictEqual(phone.online, true);
  assert.strictEqual(phone.status, 'ready');
  assert.strictEqual(phone.catalogUrl, 'http://cached/catalog');
  assert(merged.some(item => item.id === 'retired'));

  context.hooks.acceptSourceDeviceSnapshot([{ id: 'phone', name: 'API phone', online: true }]);
  assert.strictEqual(context.sourceDevicesById.phone.name, 'API phone');
  assert.strictEqual(context.sourceDevicesById.phone.catalogUrl, 'http://cached/catalog');
  assert.strictEqual(JSON.parse(stored['beanhouse:source-devices']).phone.online, true);
}

// A realtime advertisement is the newest authority. It overwrites stale API
// display state but preserves useful fields omitted by the event payload.
{
  const context = {
    plainObject(value) { return !!value && typeof value === 'object' && !Array.isArray(value); },
    sourceDevicesById: { phone: { id: 'phone', name: 'API phone', online: false, available: true, catalogUrl: 'http://phone/catalog' } },
    deviceSources: [{ id: 'phone', name: 'Stale display', online: false }],
    remoteSources: [{ id: 'phone', name: 'Stale display', online: false }],
    route: 'home', remoteSourceId: null, remoteLoading: false, sourceError: '', sourceRequestId: 0,
    localStorage: { setItem() {} }, safeStoreJson() { return true; }, logEvent() {}, render() {}, loadSourcePath() {}, focusFirst() {}
  };
  vm.runInNewContext([
    functionSource('sourceDeviceList'),
    functionSource('prunedSourceDevices'),
    functionSource('sourceSeenStamp'),
    functionSource('persistSourceDevices'),
    functionSource('mergeSourceDeviceState'),
    functionSource('mergeSourceDevices'),
    functionSource('updateSourceDevice'),
    'this.update=updateSourceDevice;'
  ].join('\n'), context);
  context.update({ name: 'Missing identity', online: true });
  assert.strictEqual(Object.keys(context.sourceDevicesById).length, 1, 'an ID-less live event must not synthesize a device');
  assert.strictEqual(context.sourceDevicesById.phone.name, 'API phone');
  context.update({ id: 'phone', name: 'Realtime phone', online: true, status: 'connected' });
  assert.strictEqual(context.sourceDevicesById.phone.name, 'Realtime phone');
  assert.strictEqual(context.sourceDevicesById.phone.online, true);
  assert.strictEqual(context.sourceDevicesById.phone.catalogUrl, 'http://phone/catalog');
  assert.strictEqual(context.deviceSources.find(item => item.id === 'phone').online, true);
  assert.strictEqual(context.remoteSources.find(item => item.id === 'phone').name, 'Realtime phone');
}

console.log('BeanHouseTV multi-sender and device registry contract tests passed');
