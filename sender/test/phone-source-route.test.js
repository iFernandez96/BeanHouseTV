'use strict';

const assert = require('assert');
const {
  ipv4Class,
  ipv4FromPeer,
  reconcilePhoneCatalogRoute
} = require('../phone-source-route');

const privateLan = [192, 168, 50, 10].join('.');
const carrierGradeNat = [100, 64, 0, 8].join('.');
assert.strictEqual(ipv4FromPeer(`::ffff:${privateLan}`), privateLan);
assert.strictEqual(ipv4FromPeer(carrierGradeNat), carrierGradeNat);
assert.strictEqual(ipv4FromPeer('::1'), null);
assert.strictEqual(ipv4Class(privateLan), 'private_lan');
assert.strictEqual(ipv4Class(carrierGradeNat), 'carrier_grade_nat');

const advertised = {
  id: 'phone-a',
  name: 'Phone A',
  type: 'phone',
  online: true,
  available: true,
  catalogUrl: `http://${carrierGradeNat}:8790/source/catalog`
};
const reconciled = reconcilePhoneCatalogRoute(advertised, `::ffff:${privateLan}`);
assert.notStrictEqual(reconciled.source, advertised, 'registration normalization does not mutate the received frame');
assert.strictEqual(advertised.catalogUrl, `http://${carrierGradeNat}:8790/source/catalog`);
assert.strictEqual(reconciled.source.catalogUrl, `http://${privateLan}:8790/source/catalog`);
assert.deepStrictEqual(reconciled.telemetry, {
  phase: 'source_registration',
  outcome: 'reconciled',
  reason: 'peer_mismatch',
  advertisedAddressClass: 'carrier_grade_nat',
  observedAddressClass: 'private_lan',
  hostMatched: false
});
assert.ok(!JSON.stringify(reconciled.telemetry).includes(privateLan));
assert.ok(!JSON.stringify(reconciled.telemetry).includes('/source/catalog'));

const validated = reconcilePhoneCatalogRoute({ ...advertised, catalogUrl: `http://${privateLan}:8790/source/catalog` }, privateLan);
assert.strictEqual(validated.telemetry.outcome, 'validated');
assert.strictEqual(validated.telemetry.hostMatched, true);

for (const [catalogUrl, reason] of [
  [undefined, 'catalog_url_missing'],
  ['not a URL', 'catalog_url_invalid'],
  [`https://${privateLan}:8790/source/catalog`, 'scheme_not_http'],
  [`http://@${privateLan}:8790/source/catalog`, 'catalog_url_noncanonical'],
  [`http://${privateLan}:8787/source/catalog`, 'port_not_allowed'],
  [`http://${privateLan}:8790/source/media`, 'catalog_path_invalid'],
  [`http://${privateLan}:8790/source/catalog?token=secret`, 'query_or_fragment_present'],
  [`http://${privateLan}:8790/source/catalog?`, 'catalog_url_noncanonical'],
  [` http://${privateLan}:8790/source/catalog `, 'catalog_url_noncanonical'],
  ['http://phone.local:8790/source/catalog', 'advertised_host_not_ipv4']
]) {
  const result = reconcilePhoneCatalogRoute({ ...advertised, catalogUrl }, privateLan);
  assert.strictEqual(result.telemetry.outcome, 'unavailable', String(catalogUrl));
  assert.strictEqual(result.telemetry.reason, reason, String(catalogUrl));
  assert.strictEqual(result.source.available, false, String(catalogUrl));
  assert.strictEqual(result.source.status, 'Phone catalog unavailable', String(catalogUrl));
  assert.ok(!Object.prototype.hasOwnProperty.call(result.source, 'catalogUrl'), String(catalogUrl));
}

const noIpv4Peer = reconcilePhoneCatalogRoute(advertised, '::1');
assert.strictEqual(noIpv4Peer.telemetry.reason, 'observed_peer_not_ipv4');
assert.strictEqual(noIpv4Peer.source.available, false);
assert.ok(!Object.prototype.hasOwnProperty.call(noIpv4Peer.source, 'catalogUrl'));

const desktop = { id: 'desktop', type: 'computer', catalogUrl: 'anything' };
assert.strictEqual(reconcilePhoneCatalogRoute(desktop, '192.0.2.1').source, desktop);

console.log('BeanHouse phone source route tests passed');
