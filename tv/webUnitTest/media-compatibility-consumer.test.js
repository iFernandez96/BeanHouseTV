'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');

test('source details consume the authoritative compatibility envelope', () => {
  assert.match(source, /compatibility=result\.compatibility\|\|\{\}/);
  assert.match(source, /direct_play:'Plays as-is'/);
  assert.match(source, /remux_needed:'Quick fix available'/);
  assert.match(source, /conversion_needed:'Conversion recommended'/);
  assert.match(source, /unsupported:'Cannot play'/);
  assert.match(source, /unknown:'Not verified'/);
  assert.doesNotMatch(source, /Likely compatible/);
});

test('non-direct and failed probes keep original playback primary with one conversion fallback', () => {
  assert.match(source, /data-source-choice=\"convert\"/);
  assert.match(source, /data-source-choice=\"original\"/);
  assert.doesNotMatch(source, /data-source-choice=\"prepare-save\"/);
  assert.match(source, /decision!==['"]direct_play['"]/);
  assert.doesNotMatch(source, /Save anyway/);
});
