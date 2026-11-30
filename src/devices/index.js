// -----------------------------------------------------------------------------
// Device registry.
//
// The integration has one device type, the Mysa thermostat (thermostat.js),
// and as many devices as the Mysa account has heating thermostats. These
// helpers turn the cloud readings into Gladys payloads and route the Gladys
// external ids back to the Mysa ids.
// -----------------------------------------------------------------------------

import {
  FEATURE,
  THERMOSTAT_MODE,
  buildDevice,
  buildStates,
  featureKeyOf,
  thermostatIdOf,
} from './thermostat.js';

export { FEATURE, THERMOSTAT_MODE, thermostatIdOf };

/** The discovery payload: one device per thermostat. */
export function buildDiscoveredDevices(gladys, thermostats) {
  return thermostats.map((thermostat) => buildDevice(gladys, thermostat));
}

/** Every state of every thermostat, in the publishStates format. */
export function buildAllStates(gladys, thermostats) {
  return thermostats.flatMap((thermostat) => buildStates(gladys, thermostat));
}

/**
 * Turn a Gladys command into a Mysa command.
 * @returns {{ id: string, setpoint?: number, heat?: boolean }}
 */
export function commandFor(gladys, device, feature, value) {
  const id = thermostatIdOf(gladys, device.external_id);
  if (!id) {
    throw new Error(`Unknown device ${device.external_id}`);
  }
  const number = Number(value);
  switch (featureKeyOf(feature.external_id)) {
    case FEATURE.TARGET_TEMPERATURE:
      if (!Number.isFinite(number)) {
        throw new Error(`Invalid setpoint: ${value}`);
      }
      return { id, setpoint: number };
    case FEATURE.MODE:
      if (number === THERMOSTAT_MODE.OFF) {
        return { id, heat: false };
      }
      if (number === THERMOSTAT_MODE.HEATING) {
        return { id, heat: true };
      }
      // Baseboard and in-floor thermostats only heat.
      throw new Error(`Mode not supported by a Mysa heating thermostat: ${value}`);
    default:
      throw new Error(`Feature ${feature.external_id} is read-only`);
  }
}
