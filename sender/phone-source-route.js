'use strict';

const net = require('net');

const PHONE_CATALOG_PORT = '8790';
const PHONE_CATALOG_PATH = '/source/catalog';

function ipv4FromPeer(value) {
  const address = String(value || '').trim();
  if (net.isIP(address) === 4) return address;
  if (address.toLowerCase().startsWith('::ffff:')) {
    const mapped = address.slice(7);
    if (net.isIP(mapped) === 4) return mapped;
  }
  return null;
}

function ipv4Class(value) {
  if (net.isIP(value) !== 4) return 'unavailable';
  const octets = value.split('.').map(Number);
  if (octets[0] === 127) return 'loopback';
  if (octets[0] === 10 || octets[0] === 192 && octets[1] === 168 || octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) return 'private_lan';
  if (octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127) return 'carrier_grade_nat';
  if (octets[0] === 169 && octets[1] === 254) return 'link_local';
  return 'public';
}

function unavailable(source, reason, advertisedAddress, observedAddress) {
  const safeSource = { ...source, available: false, status: 'Phone catalog unavailable' };
  delete safeSource.catalogUrl;
  return {
    source: safeSource,
    telemetry: {
      phase: 'source_registration',
      outcome: 'unavailable',
      reason,
      advertisedAddressClass: ipv4Class(advertisedAddress),
      observedAddressClass: ipv4Class(observedAddress),
      hostMatched: false
    }
  };
}

function reconcilePhoneCatalogRoute(source, remoteAddress) {
  if (!source || source.type !== 'phone') {
    return { source, telemetry: { phase: 'source_registration', outcome: 'not_phone' } };
  }

  const observedAddress = ipv4FromPeer(remoteAddress);
  if (!observedAddress) return unavailable(source, 'observed_peer_not_ipv4', null, null);
  if (typeof source.catalogUrl !== 'string' || !source.catalogUrl) {
    return unavailable(source, 'catalog_url_missing', null, observedAddress);
  }

  let advertised;
  try { advertised = new URL(source.catalogUrl); }
  catch { return unavailable(source, 'catalog_url_invalid', null, observedAddress); }

  const advertisedAddress = ipv4FromPeer(advertised.hostname);
  if (advertised.protocol !== 'http:') return unavailable(source, 'scheme_not_http', advertisedAddress, observedAddress);
  if (advertised.username || advertised.password) return unavailable(source, 'credentials_present', advertisedAddress, observedAddress);
  if (advertised.port !== PHONE_CATALOG_PORT) return unavailable(source, 'port_not_allowed', advertisedAddress, observedAddress);
  if (advertised.pathname !== PHONE_CATALOG_PATH) return unavailable(source, 'catalog_path_invalid', advertisedAddress, observedAddress);
  if (advertised.search || advertised.hash) return unavailable(source, 'query_or_fragment_present', advertisedAddress, observedAddress);
  if (!advertisedAddress) return unavailable(source, 'advertised_host_not_ipv4', null, observedAddress);
  if (source.catalogUrl !== `http://${advertisedAddress}:${PHONE_CATALOG_PORT}${PHONE_CATALOG_PATH}`) return unavailable(source, 'catalog_url_noncanonical', advertisedAddress, observedAddress);

  const hostMatched = advertisedAddress === observedAddress;
  return {
    source: { ...source, catalogUrl: `http://${observedAddress}:${PHONE_CATALOG_PORT}${PHONE_CATALOG_PATH}` },
    telemetry: {
      phase: 'source_registration',
      outcome: hostMatched ? 'validated' : 'reconciled',
      reason: hostMatched ? 'peer_match' : 'peer_mismatch',
      advertisedAddressClass: ipv4Class(advertisedAddress),
      observedAddressClass: ipv4Class(observedAddress),
      hostMatched
    }
  };
}

module.exports = {
  PHONE_CATALOG_PATH,
  PHONE_CATALOG_PORT,
  ipv4Class,
  ipv4FromPeer,
  reconcilePhoneCatalogRoute
};
