'use strict';

const assert = require('assert');
const path = require('path');
const { spawnSync } = require('child_process');

const server = path.join(__dirname, '..', 'server.js');
const env = { ...process.env };
delete env.BEANHOUSE_SOURCE_TOKEN;
delete env.BEAMTV_SOURCE_TOKEN;

const missing = spawnSync(process.execPath, [server], { env, encoding: 'utf8' });
assert.notStrictEqual(missing.status, 0, 'the sender must fail closed when the source token is absent');
const output = `${missing.stdout || ''}\n${missing.stderr || ''}`;
assert.ok(output.includes('BEANHOUSE_SOURCE_TOKEN is required'), 'startup explains the required configuration');
assert.ok(!/[0-9a-f]{32,}/i.test(output), 'startup failure never reveals a credential-like value');

const legacyOnly = spawnSync(process.execPath, [server], {
  env: { ...env, BEAMTV_SOURCE_TOKEN: 'legacy-test-placeholder' },
  encoding: 'utf8'
});
assert.notStrictEqual(legacyOnly.status, 0, 'the legacy alias must not mask a missing public-release token');
assert.ok(`${legacyOnly.stdout || ''}\n${legacyOnly.stderr || ''}`.includes('BEANHOUSE_SOURCE_TOKEN is required'));

console.log('Required public sender configuration tests passed');
