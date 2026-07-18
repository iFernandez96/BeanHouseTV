'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
const matrix = fs.readFileSync(require.resolve('../docs/cycle-4-loop-2-tv-robustness.md'), 'utf8');

function functionSource(name) {
  const match = app.match(new RegExp('  function ' + name + '\\([^\\n]+'));
  assert(match, `missing ${name}`);
  return match[0];
}

assert.equal((app.match(/localStorage\.setItem\('beanhouse:/g) || []).length, 0, 'application scalar writes must not bypass the guard');
assert.equal((app.match(/safeStoreText\('beanhouse:/g) || []).length, 29, 'every current scalar write must be guarded');
for (const contract of [
  "safeStoreText('beanhouse:desktop-base-url',normalized)",
  "safeStoreText('beanhouse:connection-key',normalizedKey)",
  "safeRemoveStored('beanhouse:connection-key')",
  "safeRemoveStored('beanhouse:desktop-base-url')",
  "safeStoreText('beanhouse:transfer-destination',root)",
  "safeStoreText('beanhouse:repeat-mode',repeatMode)",
  "safeStoreText('beanhouse:preferred-subtitle-language',language)",
  "pruneLegacyRemoteKeys"
]) assert(app.includes(contract), `missing guarded scalar consumer: ${contract}`);

{
  const toasts = [];
  const errors = [];
  let now = 20000;
  const context = {
    String,
    Date: { now() { return now; } },
    persistenceFailureAt: 0,
    localStorage: {
      setItem() { throw new Error('Quota exceeded'); },
      removeItem() { throw new Error('Storage unavailable'); }
    },
    console: { error(...args) { errors.push(args); } },
    window: null,
    showToast(message, type) { toasts.push({ message, type }); },
    setTimeout(callback) { callback(); }
  };
  context.window = { console: context.console };
  vm.createContext(context);
  vm.runInContext([
    functionSource('safeStoreText'),
    functionSource('safeRemoveStored'),
    'this.hooks={store:safeStoreText,remove:safeRemoveStored};'
  ].join('\n'), context);
  assert.equal(context.hooks.store('beanhouse:test', 'value'), false);
  assert.equal(toasts.length, 1);
  now += 11000;
  assert.equal(context.hooks.remove('beanhouse:test'), false);
  assert.equal(toasts.length, 2);
  assert.equal(toasts[1].type, 'error');
  assert.match(toasts[1].message, /may not survive a restart/i);
  assert.equal(errors.length, 2);
}

for (let index = 1; index <= 24; index += 1) {
  assert(matrix.includes(`C4R-${String(index).padStart(2, '0')}`), `missing robustness row ${index}`);
}
for (const id of ['C4R-C1', 'C4R-C2', 'C4R-C3']) assert(matrix.includes(id));

console.log('BeanHouseTV Cycle 4 Loop 2 robustness contracts passed');
