// -----------------------------------------------------------------------------
// Mysa cloud REST API (the one of the Mysa mobile app).
//
// Reads: `GET /devices` (the thermostats of the account and their settings)
// and `GET /devices/state` (their last readings, one call for all of them).
// Writes: `POST /state/{id}/update`, the path the current app uses to change
// the setpoint and the mode. Every call carries the Cognito ID token, raw.
//
// Temperatures are always in °C on the API side, whatever the display unit
// the user chose on the thermostat.
// -----------------------------------------------------------------------------

export const API_URL = 'https://mysa-backend.mysa.cloud';
const REQUEST_TIMEOUT_MS = 15_000;

// Source of a state update, as the mobile app declares it (required).
const UPDATE_SOURCE_APP = 3;

// Thermostat mode codes. Legacy state (`TstatMode`): 1 = off, 3 = heat, 5 =
// heat regulated on the ambient sensor (in-floor). Structured state writes
// (`modes.mode`): 0 = off, 4 = heat.
const LEGACY_MODE_OFF = 1;
const LEGACY_HEAT_MODES = new Set([3, 5]);
export const UPDATE_MODE = { OFF: 0, HEAT: 4 };

// Electric heating models: baseboard (V1, V2, Lite, V3) and in-floor. The
// mini-split (AC-), central HVAC (ST-) and other families have other modes and
// are not handled yet.
const HEATING_MODEL = /^(BB|INF)-/i;

/** Setpoints the thermostats accept: 0.5 °C steps. */
export function roundSetpoint(value) {
  return Math.round(Number(value) * 2) / 2;
}

export function isHeatingModel(model) {
  return HEATING_MODEL.test(String(model ?? ''));
}

export function isLiteModel(model) {
  return /-L$/i.test(String(model ?? ''));
}

export function isInFloorModel(model) {
  return /^INF-/i.test(String(model ?? ''));
}

/**
 * A field of the legacy state: `{ v, t }` or a bare value, -1 meaning
 * "no value".
 */
export function stateValue(field) {
  const value = field !== null && typeof field === 'object' ? field.v : field;
  if (value === undefined || value === null || value === -1 || value === '') {
    return undefined;
  }
  return value;
}

function numberOrUndefined(value) {
  const number = Number(value);
  return value === undefined || !Number.isFinite(number) ? undefined : number;
}

/**
 * Merge a device of `GET /devices` and its state of `GET /devices/state` into
 * the reading the integration works with.
 */
export function toThermostat(id, device = {}, state = {}) {
  const field = (key) => stateValue(state[key]);
  const legacyMode = numberOrUndefined(field('TstatMode'));
  let mode;
  if (legacyMode === LEGACY_MODE_OFF) {
    mode = 'off';
  } else if (LEGACY_HEAT_MODES.has(legacyMode)) {
    mode = 'heat';
  }
  let duty = numberOrUndefined(field('Duty'));
  if (duty !== undefined && duty > 1) {
    // Some firmwares report a percentage.
    duty /= 100;
  }
  const voltage = numberOrUndefined(field('Voltage')) ?? numberOrUndefined(device.Voltage);
  const current = numberOrUndefined(field('Current'));
  const connected = field('Connected');
  return {
    id,
    name: String(device.Name ?? `Mysa ${id}`),
    model: String(device.Model ?? ''),
    minSetpoint: numberOrUndefined(device.MinSetpoint) ?? 5,
    maxSetpoint: numberOrUndefined(device.MaxSetpoint) ?? 30,
    connected: connected === undefined ? undefined : connected === true || connected === 1,
    temperature:
      numberOrUndefined(field('CorrectedTemp')) ?? numberOrUndefined(field('SensorTemp')),
    floorTemperature: numberOrUndefined(field('Infloor')),
    humidity: numberOrUndefined(field('Humidity')),
    setpoint: numberOrUndefined(field('SetPoint')),
    mode,
    duty,
    // Average heating power: the heater draws `current` while the relay is
    // closed, `duty` of the time.
    power:
      duty !== undefined && voltage > 0 && current > 0
        ? Math.round(duty * voltage * current)
        : undefined,
  };
}

export class MysaClient {
  /**
   * @param {{ auth: { getIdToken(): Promise<string>, invalidate(): void }, fetch?: typeof fetch }} options
   */
  constructor({ auth, fetch = globalThis.fetch }) {
    this.auth = auth;
    this.fetch = fetch;
    this.skippedModels = [];
  }

  async request(method, path, body, retry = true) {
    const token = await this.auth.getIdToken();
    const response = await this.fetch(`${API_URL}${path}`, {
      method,
      headers: {
        authorization: token,
        accept: 'application/json',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.status === 401 && retry) {
      // Token revoked before its expiry: sign in again, once.
      this.auth.invalidate();
      return this.request(method, path, body, false);
    }
    if (!response.ok) {
      throw new Error(`Mysa API ${method} ${path} failed: HTTP ${response.status}`);
    }
    return response.json().catch(() => ({}));
  }

  /** The heating thermostats of the account, with their last readings. */
  async getThermostats() {
    const [{ DevicesObj: devices = {} }, { DeviceStatesObj: states = {} }] = await Promise.all([
      this.request('GET', '/devices'),
      this.request('GET', '/devices/state'),
    ]);
    // Kept for the logs: the models of the account the integration skips.
    this.skippedModels = Object.values(devices)
      .filter((device) => !isHeatingModel(device.Model))
      .map((device) => String(device.Model));
    return Object.entries(devices)
      .filter(([, device]) => isHeatingModel(device.Model))
      .map(([id, device]) => toThermostat(device.Id ?? id, device, states[device.Id ?? id]));
  }

  async setSetpoint(id, setpoint) {
    await this.request('POST', `/state/${encodeURIComponent(id)}/update`, {
      source: UPDATE_SOURCE_APP,
      targetHeat: { setpoint: roundSetpoint(setpoint) },
    });
  }

  async setMode(id, heat) {
    await this.request('POST', `/state/${encodeURIComponent(id)}/update`, {
      source: UPDATE_SOURCE_APP,
      modes: { mode: heat ? UPDATE_MODE.HEAT : UPDATE_MODE.OFF },
    });
  }
}
