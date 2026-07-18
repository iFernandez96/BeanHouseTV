'use strict';

// Brand environment helper. The sender is branded BeanHouse; deployments that
// predate the rename (for example the existing systemd unit) still export
// BEAMTV_* variables. Read the BEANHOUSE_* name first and fall back to the
// legacy BEAMTV_* name so both keep working until every unit file is updated.
function brandEnv(suffix) {
  const primary = process.env['BEANHOUSE_' + suffix];
  if (primary !== undefined) return primary;
  return process.env['BEAMTV_' + suffix];
}

module.exports = { brandEnv };
