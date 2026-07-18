'use strict';

// Host tests for the pure mDNS advertisement layer (discovery.js). No sockets:
// these exercise the packet policy the responder wraps, including the exact
// discovery contract the phone matches (_beanhouse._tcp / TXT fields).

const assert = require('assert');
const {
  SERVICE_TYPE, META_QUERY, TYPE,
  buildQuery, parsePacket, decodeName, decodeSrv, decodeTxt,
  createAdvertisement, createDiscoveryResponder
} = require('../discovery');

const advertisement = createAdvertisement({
  port: 8787,
  hostname: 'kali-station.lan',
  addresses: ['192.0.2.13', '198.51.100.5', 'not-an-ip'],
  txt: { extra: 'yes' }
});

// Identity: hostname is sanitized to its first label, service type is fixed.
assert.strictEqual(advertisement.serviceType, '_beanhouse._tcp.local');
assert.strictEqual(advertisement.targetHost, 'kali-station.local');
assert.strictEqual(advertisement.instanceFqdn, 'BeanHouse kali-station._beanhouse._tcp.local');
assert.deepStrictEqual(advertisement.addresses, ['192.0.2.13', '198.51.100.5'], 'invalid addresses are dropped');

// PTR query for the service type returns the full record set.
const response = advertisement.responseFor(buildQuery(SERVICE_TYPE, TYPE.PTR));
assert.ok(response, 'PTR query must be answered');
const parsed = parsePacket(response);
assert.strictEqual(parsed.flags & 0x8400, 0x8400, 'response must set QR|AA');
const byType = type => parsed.answers.filter(record => record.type === type);
const ptr = byType(TYPE.PTR).find(record => record.name.toLowerCase() === SERVICE_TYPE);
assert.ok(ptr, 'PTR for the service type present');
assert.strictEqual(decodeName(response, ptr.rdataOffset).name, advertisement.instanceFqdn);
const srv = byType(TYPE.SRV)[0];
assert.ok(srv, 'SRV present');
assert.strictEqual(srv.name, advertisement.instanceFqdn);
const srvData = decodeSrv(response, srv);
assert.strictEqual(srvData.port, 8787);
assert.strictEqual(srvData.target, 'kali-station.local');
const txt = decodeTxt(byType(TYPE.TXT)[0]);
assert.strictEqual(txt.ver, '1');
assert.strictEqual(txt.proto, 'beanhouse-signal/1');
assert.strictEqual(txt.name, 'kali-station');
assert.strictEqual(txt.ws, '/ws');
assert.strictEqual(txt.health, '/api/health');
assert.strictEqual(txt.apk, '/BeanHouseSender.apk');
assert.strictEqual(txt.extra, 'yes');
assert.ok(!Object.values(txt).some(value => /token/i.test(value)), 'TXT must never carry a token');
assert.ok(!Object.keys(txt).some(key => /token|secret|pass/i.test(key)), 'TXT keys must never look like credentials');
const aRecords = byType(TYPE.A);
assert.strictEqual(aRecords.length, 2, 'one A record per LAN address');
assert.deepStrictEqual(aRecords.map(record => Array.from(record.rdata).join('.')).sort(), ['192.0.2.13', '198.51.100.5']);

// Instance SRV/TXT query answers directly (NsdManager resolve step).
const resolve = parsePacket(advertisement.responseFor(buildQuery(advertisement.instanceFqdn, TYPE.SRV)));
assert.ok(resolve.answers.some(record => record.type === TYPE.SRV), 'instance SRV answered');
assert.ok(resolve.answers.some(record => record.type === TYPE.A), 'A records ride along with SRV');

// Meta-query (_services._dns-sd._udp) enumerates the service type.
const meta = parsePacket(advertisement.responseFor(buildQuery(META_QUERY, TYPE.PTR)));
const metaPtr = meta.answers.find(record => record.type === TYPE.PTR && record.name.toLowerCase() === META_QUERY);
assert.ok(metaPtr, 'meta-query answered');
assert.strictEqual(decodeName(advertisement.responseFor(buildQuery(META_QUERY, TYPE.PTR)), metaPtr.rdataOffset).name, SERVICE_TYPE);

// Host A query answered; unrelated names and non-query packets are ignored.
assert.ok(advertisement.responseFor(buildQuery('kali-station.local', TYPE.A)), 'A query answered');
assert.strictEqual(advertisement.responseFor(buildQuery('_googlecast._tcp.local', TYPE.PTR)), null, 'other services ignored');
assert.strictEqual(advertisement.responseFor(advertisement.announcePacket()), null, 'responses (QR=1) are never answered');
assert.strictEqual(advertisement.responseFor(Buffer.from([1, 2, 3])), null, 'garbage is ignored, never thrown');

// Announce carries the full set with live TTLs; goodbye zeroes every TTL.
const announce = parsePacket(advertisement.announcePacket());
assert.ok(announce.answers.length >= 5);
assert.ok(announce.answers.every(record => record.ttl > 0));
const goodbye = parsePacket(advertisement.goodbyePacket());
assert.ok(goodbye.answers.every(record => record.ttl === 0), 'goodbye must zero TTLs');

// Case-insensitive matching (mDNS requirement).
assert.ok(advertisement.responseFor(buildQuery('_BEANHOUSE._TCP.LOCAL', TYPE.PTR)), 'query matching is case-insensitive');

// Instance name override.
const named = createAdvertisement({ port: 9000, hostname: 'host', instanceName: 'Living Room Hub', addresses: [] });
assert.strictEqual(named.instanceFqdn, 'Living Room Hub._beanhouse._tcp.local');

// Guard rails: invalid port throws (the caller catches and disables discovery).
assert.throws(() => createAdvertisement({ port: 0 }));
assert.throws(() => createAdvertisement({ port: 70000 }));

// Responder lifecycle without touching the network: stop before start is a
// no-op and state stays observable.
const responder = createDiscoveryResponder({ port: 8787, hostname: 'host', addresses: ['192.0.2.13'], log: () => {} });
assert.strictEqual(responder.state(), 'stopped');
responder.stop();
assert.strictEqual(responder.state(), 'stopped');

console.log('discovery tests passed');
