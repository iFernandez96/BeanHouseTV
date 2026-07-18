'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');

test('source saves obtain an optional catalog digest before download admission', () => {
  assert.match(app, /function saveSourceEntry\(/);
  assert.match(app, /entry\.hashUrl/);
  assert.match(app, /offer\.sha256=digest/);
  assert.match(app, /fallback:'size'/);
});

test('system and direct transfers enforce SHA-256 when offered and retain legacy size verification', () => {
  assert.match(app, /function hashFileAsync\(/);
  assert.match(app, /integrity_mismatch/);
  assert.match(app, /integrity_verification_skipped/);
  assert.match(app, /incoming\.hasher\.update\(chunk\)/);
  assert.match(app, /actualSha256!==incoming\.expectedSha256/);
});

test('sidecar subtitles support discovery, AVPlay selection, and remote-friendly sync controls', () => {
  assert.match(app, /discoverAdjacentSubtitles/);
  assert.match(app, /setExternalSubtitlePath/);
  assert.match(app, /setSubtitlePosition/);
  assert.match(app, /data-subtitle-kind="external"/);
  assert.match(app, /data-subtitle-sync="-500"/);
});

test('signaling echoes sender targeting and rejects cross-wired concurrent offers', () => {
  assert.match(app, /msg\.senderConnectionId\|\|msg\.connectionId/);
  assert.match(app, /payload\.targetConnectionId=targetConnectionId/);
  assert.match(app, /type:'receiver-busy'/);
  assert.match(app, /activeSignalSenderId/);
});
