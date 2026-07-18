'use strict';

const assert = require('assert');
const { CAPTURED_CATALOG_QUERY, CATALOG_QUERY, run } = require('../tools/reproduce-tv-phone-catalog');

run().then(result => {
  assert.strictEqual(result.isolated, true);
  assert.strictEqual(result.roomRegistration, 'passed');
  assert.strictEqual(result.sourceRosterRouting, 'passed');
  assert.match(result.oldAdvertisedRoute, /^failed:/);
  assert.strictEqual(result.reconciledRoute, 'passed');
  assert.strictEqual(result.catalogAuthentication, 'none-as-designed');
  assert.strictEqual(result.capturedCatalogQuery, CAPTURED_CATALOG_QUERY);
  assert.strictEqual(result.catalogQuery, CATALOG_QUERY);
  assert.strictEqual(result.telemetryOutcome, 'reconciled');
  console.log('BeanHouse phone catalog reproducer tests passed');
}).catch(error => { console.error(error); process.exit(1); });
