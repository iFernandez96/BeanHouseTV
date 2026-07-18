'use strict';

const assert = require('assert');
const { brandEnv } = require('../env');

// Unset on both names: undefined.
delete process.env.BEANHOUSE_BRAND_ENV_PROBE;
delete process.env.BEAMTV_BRAND_ENV_PROBE;
assert.strictEqual(brandEnv('BRAND_ENV_PROBE'), undefined);

// Legacy-only deployments (old systemd unit) keep working.
process.env.BEAMTV_BRAND_ENV_PROBE = 'legacy';
assert.strictEqual(brandEnv('BRAND_ENV_PROBE'), 'legacy');

// The BeanHouse name wins whenever it is set, including empty string.
process.env.BEANHOUSE_BRAND_ENV_PROBE = 'primary';
assert.strictEqual(brandEnv('BRAND_ENV_PROBE'), 'primary');
process.env.BEANHOUSE_BRAND_ENV_PROBE = '';
assert.strictEqual(brandEnv('BRAND_ENV_PROBE'), '');

delete process.env.BEANHOUSE_BRAND_ENV_PROBE;
delete process.env.BEAMTV_BRAND_ENV_PROBE;

console.log('BeanHouse brand env fallback checks passed');
