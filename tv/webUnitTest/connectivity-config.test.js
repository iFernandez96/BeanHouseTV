'use strict';

const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const source = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const helperStart = source.indexOf('function normalizeDesktopBaseUrl');
const helperEnd = source.indexOf('function newPlaybackId');
assert(helperStart >= 0 && helperEnd > helperStart, 'connectivity helpers must remain extractable');
const helperSource = source.slice(helperStart, helperEnd);

function helpers(base, key) {
  const context = { desktopBaseUrl: base, sourceToken: key, String, Number };
  vm.createContext(context);
  vm.runInContext(helperSource, context);
  return context;
}

{
  const h = helpers('https://sender.example.test:8787', 'placeholder-key-1234');
  assert.strictEqual(h.normalizeDesktopBaseUrl(' HTTPS://Sender.Example.Test:8787/ '), 'https://sender.example.test:8787');
  assert.strictEqual(h.normalizeDesktopBaseUrl('https://media.example.test/base/'), 'https://media.example.test/base');
  assert.strictEqual(h.normalizeDesktopBaseUrl('ftp://media.example.test:8787'), null);
  assert.strictEqual(h.normalizeDesktopBaseUrl('/relative'), null);
  assert.strictEqual(h.normalizeDesktopBaseUrl('http://' + 'user:placeholder@' + 'media.example.test'), null);
  assert.strictEqual(h.normalizeDesktopBaseUrl('http://media.example.test:70000'), null);
  assert.strictEqual(h.normalizeDesktopBaseUrl('http://media.example.test/path?query=invalid'), null);
  assert.strictEqual(h.normalizeConnectionKey('too-short'), null);
  assert.strictEqual(h.normalizeConnectionKey('contains whitespace key'), null);
  assert.strictEqual(h.normalizeConnectionKey('placeholder-key-1234'), 'placeholder-key-1234');
  assert.strictEqual(h.connectionConfigured(), true);
  assert.strictEqual(h.desktopUrl('/api/devices'), 'https://sender.example.test:8787/api/devices');
  assert.strictEqual(h.desktopWsUrl('/ws'), 'wss://sender.example.test:8787/ws');
}

{
  const h = helpers('', '');
  assert.strictEqual(h.connectionConfigured(), false);
  assert.strictEqual(h.desktopUrl('/api/devices'), 'about:blank', 'unconfigured app must fail closed without network contact');
  assert.strictEqual(h.maskedConnectionKey(), 'Not configured');
}

assert(!/[0-9a-f]{40,}/.test(source), 'no embedded shared credential is allowed');
assert(!source.includes('DEFAULT_DESKTOP_BASE_URL'), 'no committed sender endpoint default is allowed');
assert(source.includes("localStorage.getItem('beanhouse:connection-key')"));
assert(source.includes("safeStoreText('beanhouse:connection-key',normalizedKey)"));
assert(source.includes("safeRemoveStored('beanhouse:connection-key')"));
assert(source.includes('type="password"'));
assert(source.includes('autocomplete="off"'));
assert(source.includes("if(!connectionConfigured()){status('Sender setup required');return;}"));
assert(source.includes("fetchWithTimeout(desktopUrl('/api/devices?token='+encodeURIComponent(sourceToken))"));
assert(source.includes("fetchWithTimeout(desktopUrl('/api/sources?token='+encodeURIComponent(sourceToken))"));
assert(source.includes('data-endpoint-action="change"'));
assert(source.includes('data-endpoint-action="reset"'));
assert(source.includes('Save and reconnect'));
assert(source.includes('restartDesktopConnectivity()'));

console.log('BeanHouseTV fail-closed runtime connectivity configuration tests passed');
