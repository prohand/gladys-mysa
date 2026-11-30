// -----------------------------------------------------------------------------
// Device type: MYSA THERMOSTAT (electric baseboard and in-floor heating).
//
// One Gladys device per thermostat of the Mysa account, keyed on the Mysa
// device id (the thermostat's Wi-Fi MAC address): external ids are forever.
//
// Features:
//   - temperature        room temperature (°C), read-only
//   - humidity           relative humidity (%), read-only
//   - floor-temperature  floor sensor (°C), in-floor models only, read-only
//   - target-temperature setpoint (°C), command
//   - mode               off / heating (THERMOSTAT_MODE), command
//   - operating-state    idle / heating (THERMOSTAT_OPERATING_STATE), read-only
//   - power              average heating power (W), read-only, not on the
//                        Lite model which has no current sensor
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';
import { isInFloorModel, isLiteModel } from '../mysa/client.js';

export const DEVICE_TYPE = 'thermostat';

export const FEATURE = {
  TEMPERATURE: 'temperature',
  HUMIDITY: 'humidity',
  FLOOR_TEMPERATURE: 'floor-temperature',
  TARGET_TEMPERATURE: 'target-temperature',
  MODE: 'mode',
  OPERATING_STATE: 'operating-state',
  POWER: 'power',
};

// Values of the Gladys core enums THERMOSTAT_MODE and
// THERMOSTAT_OPERATING_STATE (server/utils/constants.js, append-only, stable
// since Gladys 5.0): the SDK exports the feature types, not these values.
export const THERMOSTAT_MODE = { OFF: 0, HEATING: 1, COOLING: 2, AUTO: 3 };
export const THERMOSTAT_OPERATING_STATE = { IDLE: 0, HEATING: 1 };

// Highest power of a Mysa baseboard thermostat: 240 V × 15 A.
const MAX_POWER_W = 3600;

export function thermostatIds(gladys, thermostatId) {
  return gladys.externalIds(DEVICE_TYPE, thermostatId);
}

/** Mysa id of a Gladys device external_id of this integration, or null. */
export function thermostatIdOf(gladys, externalId) {
  const prefix = `${gladys.externalId(DEVICE_TYPE)}:`;
  if (typeof externalId !== 'string' || !externalId.startsWith(prefix)) {
    return null;
  }
  // A feature external_id carries `:<feature key>` after the Mysa id.
  return externalId.slice(prefix.length).split(':')[0] || null;
}

function feature(ids, key, fields) {
  return { external_id: ids.feature(key), ...fields };
}

function sensor(ids, key, name, category, type, unit, min, max) {
  return feature(ids, key, {
    name,
    category,
    type,
    unit,
    min,
    max,
    read_only: true,
    has_feedback: false,
  });
}

/** The discovery payload of one thermostat. */
export function buildDevice(gladys, thermostat) {
  const ids = thermostatIds(gladys, thermostat.id);
  const { TEMPERATURE_SENSOR, HUMIDITY_SENSOR, THERMOSTAT, ENERGY_SENSOR } =
    DEVICE_FEATURE_CATEGORIES;
  const features = [
    sensor(
      ids,
      FEATURE.TEMPERATURE,
      'Temperature',
      TEMPERATURE_SENSOR,
      DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
      DEVICE_FEATURE_UNITS.CELSIUS,
      -20,
      60,
    ),
    sensor(
      ids,
      FEATURE.HUMIDITY,
      'Humidity',
      HUMIDITY_SENSOR,
      DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
      DEVICE_FEATURE_UNITS.PERCENT,
      0,
      100,
    ),
  ];
  if (isInFloorModel(thermostat.model)) {
    features.push(
      sensor(
        ids,
        FEATURE.FLOOR_TEMPERATURE,
        'Floor temperature',
        TEMPERATURE_SENSOR,
        DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
        DEVICE_FEATURE_UNITS.CELSIUS,
        -20,
        60,
      ),
    );
  }
  features.push(
    feature(ids, FEATURE.TARGET_TEMPERATURE, {
      name: 'Setpoint',
      category: THERMOSTAT,
      type: DEVICE_FEATURE_TYPES.THERMOSTAT.TARGET_TEMPERATURE,
      unit: DEVICE_FEATURE_UNITS.CELSIUS,
      min: thermostat.minSetpoint,
      max: thermostat.maxSetpoint,
      read_only: false,
      has_feedback: true,
    }),
    feature(ids, FEATURE.MODE, {
      name: 'Mode',
      category: THERMOSTAT,
      type: DEVICE_FEATURE_TYPES.THERMOSTAT.MODE,
      min: THERMOSTAT_MODE.OFF,
      max: THERMOSTAT_MODE.HEATING,
      read_only: false,
      has_feedback: true,
    }),
    feature(ids, FEATURE.OPERATING_STATE, {
      name: 'Heating',
      category: THERMOSTAT,
      type: DEVICE_FEATURE_TYPES.THERMOSTAT.OPERATING_STATE,
      min: THERMOSTAT_OPERATING_STATE.IDLE,
      max: THERMOSTAT_OPERATING_STATE.HEATING,
      read_only: true,
      has_feedback: false,
    }),
  );
  if (!isLiteModel(thermostat.model)) {
    features.push(
      sensor(
        ids,
        FEATURE.POWER,
        'Heating power',
        ENERGY_SENSOR,
        DEVICE_FEATURE_TYPES.ENERGY_SENSOR.POWER,
        DEVICE_FEATURE_UNITS.WATT,
        0,
        MAX_POWER_W,
      ),
    );
  }
  return {
    name: thermostat.name,
    external_id: ids.device,
    // Refreshed by the integration's own timer (one API call for every
    // thermostat), not by Gladys' per-device polling.
    should_poll: false,
    features,
    params: [{ name: 'mysa_model', value: thermostat.model || 'unknown' }],
  };
}

/**
 * The states of one thermostat reading, in the publishStates format. A value
 * the thermostat did not report is left out.
 */
export function buildStates(gladys, thermostat) {
  const ids = thermostatIds(gladys, thermostat.id);
  const values = {
    [FEATURE.TEMPERATURE]: thermostat.temperature,
    [FEATURE.HUMIDITY]: thermostat.humidity,
    [FEATURE.TARGET_TEMPERATURE]: thermostat.setpoint,
    [FEATURE.MODE]:
      thermostat.mode === undefined
        ? undefined
        : thermostat.mode === 'heat'
          ? THERMOSTAT_MODE.HEATING
          : THERMOSTAT_MODE.OFF,
    [FEATURE.OPERATING_STATE]: operatingState(thermostat),
  };
  if (isInFloorModel(thermostat.model)) {
    values[FEATURE.FLOOR_TEMPERATURE] = thermostat.floorTemperature;
  }
  if (!isLiteModel(thermostat.model)) {
    values[FEATURE.POWER] =
      thermostat.mode === 'off' ? 0 : (thermostat.power ?? (thermostat.duty === 0 ? 0 : undefined));
  }
  return Object.entries(values)
    .filter(([, state]) => state !== undefined)
    .map(([key, state]) => ({ device_feature_external_id: ids.feature(key), state }));
}

/** Idle or heating, from the share of time the relay is closed. */
export function operatingState(thermostat) {
  if (thermostat.mode === 'off') {
    return THERMOSTAT_OPERATING_STATE.IDLE;
  }
  if (thermostat.duty === undefined) {
    return undefined;
  }
  return thermostat.duty > 0 ? THERMOSTAT_OPERATING_STATE.HEATING : THERMOSTAT_OPERATING_STATE.IDLE;
}

/** The feature key of a feature external_id (`...:<id>:<key>`). */
export function featureKeyOf(externalId) {
  return String(externalId).split(':').pop();
}
