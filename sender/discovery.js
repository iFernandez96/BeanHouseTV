'use strict';

// Dependency-free mDNS/DNS-SD advertisement for the BeanHouse sender server
// (cycle-7 feature #24). Clients discover the server instead of hardcoding an
// IP address.
//
// Discovery contract (the phone side matches this):
//   Service type : _beanhouse._tcp.local  (Android NsdManager: "_beanhouse._tcp.")
//   Instance     : "BeanHouse <host>" by default (BEANHOUSE_DISCOVERY_NAME overrides)
//   SRV          : target <host>.local, port = the server's bound HTTP port
//   A            : <host>.local -> every non-internal IPv4 on the machine
//   TXT          : ver=1  proto=beanhouse-signal/1  name=<host>
//                  ws=/ws  health=/api/health  apk=/BeanHouseSender.apk
//   NEVER in TXT : the source token or any credential. Discovery only says
//                  where the server is, not how to authorize against it.
//
// Layering (standalone-first): createAdvertisement() is pure packet policy —
// no sockets, fully host-testable (test/discovery.test.js). The thin
// createDiscoveryResponder() wraps it with a UDP socket, and every socket
// failure is reported through the injected log and never thrown to the caller.

const dgram = require('dgram');
const os = require('os');

const MDNS_ADDRESS = '224.0.0.251';
const MDNS_PORT = 5353;
const SERVICE_TYPE = '_beanhouse._tcp.local';
const META_QUERY = '_services._dns-sd._udp.local';
const TYPE = { A: 1, PTR: 12, TXT: 16, SRV: 33, ANY: 255 };
const CLASS_IN = 1;
const CACHE_FLUSH = 0x8000;
const FLAGS_RESPONSE = 0x8400; // QR | AA

// --- DNS wire helpers --------------------------------------------------------

function encodeName(name) {
  const labels = String(name).split('.').filter(Boolean);
  const parts = [];
  for (const label of labels) {
    const raw = Buffer.from(label, 'utf8');
    if (raw.length === 0 || raw.length > 63) throw new Error('Invalid DNS label: ' + label);
    parts.push(Buffer.from([raw.length]), raw);
  }
  parts.push(Buffer.from([0]));
  return Buffer.concat(parts);
}

// Decodes a possibly-compressed name; returns { name, next } where next is the
// offset immediately after the name at `offset` (not after any pointer target).
function decodeName(message, offset) {
  const labels = [];
  let cursor = offset, next = -1, hops = 0;
  while (true) {
    if (cursor >= message.length) throw new Error('Truncated name');
    const length = message[cursor];
    if (length === 0) { if (next < 0) next = cursor + 1; break; }
    if ((length & 0xc0) === 0xc0) {
      if (cursor + 1 >= message.length) throw new Error('Truncated pointer');
      if (next < 0) next = cursor + 2;
      cursor = ((length & 0x3f) << 8) | message[cursor + 1];
      if (++hops > 32) throw new Error('Compression loop');
      continue;
    }
    if (cursor + 1 + length > message.length) throw new Error('Truncated label');
    labels.push(message.toString('utf8', cursor + 1, cursor + 1 + length));
    cursor += 1 + length;
  }
  return { name: labels.join('.'), next };
}

function encodeRecord(name, type, cls, ttl, rdata) {
  const head = encodeName(name);
  const fixed = Buffer.alloc(10);
  fixed.writeUInt16BE(type, 0);
  fixed.writeUInt16BE(cls, 2);
  fixed.writeUInt32BE(ttl >>> 0, 4);
  fixed.writeUInt16BE(rdata.length, 8);
  return Buffer.concat([head, fixed, rdata]);
}

function encodeSrvData(priority, weight, port, target) {
  const fixed = Buffer.alloc(6);
  fixed.writeUInt16BE(priority, 0);
  fixed.writeUInt16BE(weight, 2);
  fixed.writeUInt16BE(port, 4);
  return Buffer.concat([fixed, encodeName(target)]);
}

function encodeTxtData(entries) {
  const parts = [];
  for (const [key, value] of Object.entries(entries)) {
    const raw = Buffer.from(`${key}=${value}`, 'utf8').subarray(0, 255);
    parts.push(Buffer.from([raw.length]), raw);
  }
  if (!parts.length) parts.push(Buffer.from([0]));
  return Buffer.concat(parts);
}

function encodeAData(address) {
  const octets = String(address).split('.').map(Number);
  if (octets.length !== 4 || octets.some(value => !Number.isInteger(value) || value < 0 || value > 255)) throw new Error('Invalid IPv4: ' + address);
  return Buffer.from(octets);
}

function buildPacket({ flags = 0, questions = [], answers = [] }) {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(0, 0);              // ID: always 0 for mDNS
  header.writeUInt16BE(flags, 2);
  header.writeUInt16BE(questions.length, 4);
  header.writeUInt16BE(answers.length, 6);
  const questionParts = questions.map(question => {
    const fixed = Buffer.alloc(4);
    fixed.writeUInt16BE(question.type, 0);
    fixed.writeUInt16BE(question.class == null ? CLASS_IN : question.class, 2);
    return Buffer.concat([encodeName(question.name), fixed]);
  });
  return Buffer.concat([header, ...questionParts, ...answers]);
}

function buildQuery(name, type) { return buildPacket({ flags: 0, questions: [{ name, type }] }); }

// Parses header + questions + answer records. rdata offsets are absolute so
// callers can decode compressed names inside PTR/SRV rdata.
function parsePacket(message) {
  if (message.length < 12) throw new Error('Truncated packet');
  const flags = message.readUInt16BE(2);
  const questionCount = message.readUInt16BE(4);
  const answerCount = message.readUInt16BE(6);
  let cursor = 12;
  const questions = [];
  for (let index = 0; index < questionCount; index++) {
    const { name, next } = decodeName(message, cursor);
    if (next + 4 > message.length) throw new Error('Truncated question');
    questions.push({ name, type: message.readUInt16BE(next), class: message.readUInt16BE(next + 2) });
    cursor = next + 4;
  }
  const answers = [];
  for (let index = 0; index < answerCount; index++) {
    const { name, next } = decodeName(message, cursor);
    if (next + 10 > message.length) throw new Error('Truncated record');
    const type = message.readUInt16BE(next);
    const cls = message.readUInt16BE(next + 2);
    const ttl = message.readUInt32BE(next + 4);
    const rdataLength = message.readUInt16BE(next + 8);
    const rdataOffset = next + 10;
    if (rdataOffset + rdataLength > message.length) throw new Error('Truncated rdata');
    answers.push({ name, type, class: cls, ttl, rdataOffset, rdata: message.subarray(rdataOffset, rdataOffset + rdataLength) });
    cursor = rdataOffset + rdataLength;
  }
  return { flags, questions, answers };
}

function decodeSrv(message, record) {
  return {
    priority: record.rdata.readUInt16BE(0),
    weight: record.rdata.readUInt16BE(2),
    port: record.rdata.readUInt16BE(4),
    target: decodeName(message, record.rdataOffset + 6).name
  };
}

function decodeTxt(record) {
  const entries = {};
  let cursor = 0;
  while (cursor < record.rdata.length) {
    const length = record.rdata[cursor];
    const pair = record.rdata.toString('utf8', cursor + 1, cursor + 1 + length);
    const separator = pair.indexOf('=');
    if (separator > 0) entries[pair.slice(0, separator)] = pair.slice(separator + 1);
    cursor += 1 + length;
  }
  return entries;
}

// --- Advertisement (pure packet policy) --------------------------------------

function lanIPv4Addresses() {
  const addresses = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const entry of list || []) {
      if (!entry.internal && entry.family === 'IPv4') addresses.push(entry.address);
    }
  }
  return addresses;
}

function sanitizeLabel(value, fallback) {
  const label = String(value == null ? '' : value).split('.')[0].replace(/[^A-Za-z0-9-]/g, '-').replace(/^-+|-+$/g, '').slice(0, 63);
  return label || fallback;
}

function createAdvertisement(options = {}) {
  const port = Number(options.port);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error('A valid port is required');
  const hostLabel = sanitizeLabel(options.hostname == null ? os.hostname() : options.hostname, 'beanhouse');
  const instanceLabel = String(options.instanceName || `BeanHouse ${hostLabel}`).replace(/\./g, '-').slice(0, 63);
  const instanceFqdn = `${instanceLabel}.${SERVICE_TYPE}`;
  const targetHost = `${hostLabel}.local`;
  const addresses = (options.addresses || lanIPv4Addresses()).filter(address => { try { encodeAData(address); return true; } catch { return false; } });
  const txt = { ver: '1', proto: 'beanhouse-signal/1', name: hostLabel, ws: '/ws', health: '/api/health', apk: '/BeanHouseSender.apk', ...(options.txt || {}) };

  function records(ttlScale) {
    const shared = Math.round(4500 * ttlScale), unique = Math.round(120 * ttlScale);
    const list = [
      encodeRecord(SERVICE_TYPE, TYPE.PTR, CLASS_IN, shared, encodeName(instanceFqdn)),
      encodeRecord(META_QUERY, TYPE.PTR, CLASS_IN, shared, encodeName(SERVICE_TYPE)),
      encodeRecord(instanceFqdn, TYPE.SRV, CLASS_IN | CACHE_FLUSH, unique, encodeSrvData(0, 0, port, targetHost)),
      encodeRecord(instanceFqdn, TYPE.TXT, CLASS_IN | CACHE_FLUSH, shared, encodeTxtData(txt))
    ];
    for (const address of addresses) list.push(encodeRecord(targetHost, TYPE.A, CLASS_IN | CACHE_FLUSH, unique, encodeAData(address)));
    return list;
  }

  function matches(left, right) { return String(left).toLowerCase() === String(right).toLowerCase(); }

  function answersFor(question) {
    const wants = type => question.type === type || question.type === TYPE.ANY;
    if (matches(question.name, SERVICE_TYPE) && wants(TYPE.PTR)) return records(1);
    if (matches(question.name, META_QUERY) && wants(TYPE.PTR)) return [encodeRecord(META_QUERY, TYPE.PTR, CLASS_IN, 4500, encodeName(SERVICE_TYPE))];
    if (matches(question.name, instanceFqdn) && (wants(TYPE.SRV) || wants(TYPE.TXT))) {
      const list = [];
      if (wants(TYPE.SRV)) list.push(encodeRecord(instanceFqdn, TYPE.SRV, CLASS_IN | CACHE_FLUSH, 120, encodeSrvData(0, 0, port, targetHost)));
      if (wants(TYPE.TXT)) list.push(encodeRecord(instanceFqdn, TYPE.TXT, CLASS_IN | CACHE_FLUSH, 4500, encodeTxtData(txt)));
      for (const address of addresses) list.push(encodeRecord(targetHost, TYPE.A, CLASS_IN | CACHE_FLUSH, 120, encodeAData(address)));
      return list;
    }
    if (matches(question.name, targetHost) && wants(TYPE.A)) return addresses.map(address => encodeRecord(targetHost, TYPE.A, CLASS_IN | CACHE_FLUSH, 120, encodeAData(address)));
    return [];
  }

  return {
    serviceType: SERVICE_TYPE,
    instanceFqdn,
    targetHost,
    port,
    txt,
    addresses: addresses.slice(),
    announcePacket() { return buildPacket({ flags: FLAGS_RESPONSE, answers: records(1) }); },
    goodbyePacket() { return buildPacket({ flags: FLAGS_RESPONSE, answers: records(0) }); },
    // Returns a response packet for an incoming mDNS query, or null when the
    // packet is a response, malformed, or asks about someone else.
    responseFor(message) {
      let parsed;
      try { parsed = parsePacket(message); } catch { return null; }
      if (parsed.flags & 0x8000) return null; // it is a response, not a query
      const answers = [];
      const seen = new Set();
      for (const question of parsed.questions) {
        for (const record of answersFor(question)) {
          const key = record.toString('base64');
          if (!seen.has(key)) { seen.add(key); answers.push(record); }
        }
      }
      return answers.length ? buildPacket({ flags: FLAGS_RESPONSE, answers }) : null;
    }
  };
}

// --- Socket wrapper (fail-soft) ----------------------------------------------

function createDiscoveryResponder(options = {}) {
  const log = typeof options.log === 'function' ? options.log : () => {};
  const advertisement = createAdvertisement(options);
  let socket = null, state = 'stopped';
  const timers = [];

  function safeSend(packet, destination) {
    if (!socket) return;
    const targetPort = destination ? destination.port : MDNS_PORT;
    const targetAddress = destination ? destination.address : MDNS_ADDRESS;
    try { socket.send(packet, 0, packet.length, targetPort, targetAddress, () => {}); } catch {}
  }
  function clearTimers() { while (timers.length) clearTimeout(timers.pop()); }
  function fail(event, error) {
    state = 'failed';
    clearTimers();
    log('WARN', event, { error: error && error.message ? error.message : String(error) });
    if (socket) { try { socket.close(); } catch {} socket = null; }
  }

  function start() {
    if (socket) return;
    state = 'starting';
    try { socket = dgram.createSocket({ type: 'udp4', reuseAddr: true }); }
    catch (error) { fail('discovery_socket_failed', error); return; }
    socket.on('error', error => fail('discovery_socket_failed', error));
    socket.on('message', (message, rinfo) => {
      const response = advertisement.responseFor(message);
      if (!response) return;
      // RFC 6762 §6.7: a query from a source port other than 5353 is a legacy
      // one-shot resolver and must receive a unicast reply; real mDNS peers
      // (port 5353) get the normal multicast response.
      safeSend(response, rinfo && rinfo.port !== MDNS_PORT ? rinfo : null);
    });
    socket.bind(MDNS_PORT, () => {
      if (!socket) return;
      try {
        socket.setMulticastTTL(255);
        socket.setMulticastLoopback(true);
        let joined = 0;
        for (const address of advertisement.addresses) { try { socket.addMembership(MDNS_ADDRESS, address); joined++; } catch {} }
        if (!joined) socket.addMembership(MDNS_ADDRESS);
      } catch (error) { fail('discovery_membership_failed', error); return; }
      state = 'advertising';
      log('INFO', 'discovery_advertising', { serviceType: advertisement.serviceType, instance: advertisement.instanceFqdn, target: advertisement.targetHost, port: advertisement.port, addresses: advertisement.addresses });
      // Unsolicited announcements per RFC 6762 §8.3: a couple of spaced repeats.
      for (const delayMs of [0, 1000, 3000]) {
        const timer = setTimeout(() => safeSend(advertisement.announcePacket()), delayMs);
        if (timer.unref) timer.unref();
        timers.push(timer);
      }
    });
  }

  function stop() {
    clearTimers();
    if (socket) {
      safeSend(advertisement.goodbyePacket());
      try { socket.close(); } catch {}
      socket = null;
    }
    if (state !== 'failed') state = 'stopped';
  }

  return { start, stop, state: () => state, advertisement };
}

module.exports = {
  SERVICE_TYPE,
  META_QUERY,
  TYPE,
  encodeName,
  decodeName,
  buildPacket,
  buildQuery,
  parsePacket,
  decodeSrv,
  decodeTxt,
  createAdvertisement,
  createDiscoveryResponder,
  lanIPv4Addresses
};
