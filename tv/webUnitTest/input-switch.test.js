'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const input = require('../js/input-switch.js');

const payload = (meta) => JSON.stringify({ values: JSON.stringify(meta) });

test('parses the phone input request', () => {
  assert.deepEqual(input.parseInputRequest(payload({ v: 1, t: 'input', source: 'HDMI1' })), { type: 'HDMI', number: 1 });
  assert.deepEqual(input.parseInputRequest(payload({ v: 1, t: 'input', source: 'HDMI4' })), { type: 'HDMI', number: 4 });
});

test('ignores everything that is not an input request', () => {
  assert.equal(input.parseInputRequest(payload({ v: 1, t: 'screen', route: 'library' })), null);
  assert.equal(input.parseInputRequest(payload({ v: 2, t: 'input', source: 'HDMI1' })), null);
  assert.equal(input.parseInputRequest(payload({ v: 1, t: 'input', source: 'HDMI9' })), null);
  assert.equal(input.parseInputRequest(payload({ v: 1, t: 'input', source: 'TV' })), null);
  assert.equal(input.parseInputRequest('not json'), null);
  assert.equal(input.parseInputRequest(JSON.stringify({ values: 'not json' })), null);
  assert.equal(input.parseInputRequest(null), null);
});

test('picks the matching connected source', () => {
  const sources = { connected: [{ type: 'TV', number: 1 }, { type: 'HDMI', number: 2 }, { type: 'hdmi', number: 1 }] };
  assert.deepEqual(input.pickSource(sources, { type: 'HDMI', number: 1 }), { type: 'hdmi', number: 1 });
  assert.deepEqual(input.pickSource(sources, { type: 'HDMI', number: 2 }), { type: 'HDMI', number: 2 });
  assert.equal(input.pickSource(sources, { type: 'HDMI', number: 3 }), null);
  assert.equal(input.pickSource({}, { type: 'HDMI', number: 1 }), null);
  assert.equal(input.pickSource(null, { type: 'HDMI', number: 1 }), null);
});
