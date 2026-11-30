import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { buildAllStates, buildDiscoveredDevices, commandFor } from '../src/devices/index.js';
import {
  FEATURE,
  THERMOSTAT_MODE,
  THERMOSTAT_OPERATING_STATE,
  operatingState,
  thermostatIdOf,
  thermostatIds,
} from '../src/devices/thermostat.js';
import { toThermostat } from '../src/mysa/client.js';
import { legacyState } from './helpers/fake-mysa.js';

const gladys = createFakeGladys();

const thermostats = [
  toThermostat('a1b2c3d4e5f6', { Name: 'Living room', Model: 'BB-V2-0' }, legacyState()),
  toThermostat(
    '0011223344aa',
    { Name: 'Bathroom', Model: 'INF-V1-0', MaxSetpoint: 28 },
    legacyState({ floor: 26.5, duty: 0 }),
  ),
  toThermostat('ffeeddccbbaa', { Name: 'Bedroom', Model: 'BB-V2-0-L' }, legacyState({ mode: 1 })),
];

const keysOf = (device) => device.features.map((f) => f.external_id.split(':').pop());

test('Gladys accepts the discovery payload', async () => {
  const fresh = createFakeGladys();
  await fresh.publishDiscoveredDevices(buildDiscoveredDevices(fresh, thermostats));
  assert.equal(fresh.fake.discoveredDevices.length, 3);
});

test('every feature carries the columns Gladys needs to create it', () => {
  for (const device of buildDiscoveredDevices(gladys, thermostats)) {
    for (const feature of device.features) {
      const where = `${device.name} / ${feature.name ?? feature.external_id}`;
      assert.ok(typeof feature.name === 'string' && feature.name.length > 0, `${where}: name`);
      assert.ok(Number.isFinite(feature.min), `${where}: min must be a finite number`);
      assert.ok(Number.isFinite(feature.max), `${where}: max must be a finite number`);
      assert.ok(feature.min <= feature.max, `${where}: min must not exceed max`);
      assert.equal(typeof feature.read_only, 'boolean', `${where}: read_only`);
      assert.equal(typeof feature.has_feedback, 'boolean', `${where}: has_feedback`);
    }
  }
});

test('external ids are built from the Mysa id, never from the name', () => {
  const [device] = buildDiscoveredDevices(gladys, thermostats);
  assert.equal(device.external_id, 'ext:test-integration:thermostat:a1b2c3d4e5f6');
  assert.equal(device.name, 'Living room');
  assert.equal(thermostatIdOf(gladys, device.external_id), 'a1b2c3d4e5f6');
  assert.equal(thermostatIdOf(gladys, `${device.external_id}:mode`), 'a1b2c3d4e5f6');
  assert.equal(thermostatIdOf(gladys, 'ext:other:thermostat:x'), null);
});

test('the features follow the model', () => {
  const [baseboard, inFloor, lite] = buildDiscoveredDevices(gladys, thermostats);
  assert.deepEqual(keysOf(baseboard), [
    FEATURE.TEMPERATURE,
    FEATURE.HUMIDITY,
    FEATURE.TARGET_TEMPERATURE,
    FEATURE.MODE,
    FEATURE.OPERATING_STATE,
    FEATURE.POWER,
  ]);
  assert.ok(keysOf(inFloor).includes(FEATURE.FLOOR_TEMPERATURE), 'in-floor: floor sensor');
  assert.ok(!keysOf(lite).includes(FEATURE.POWER), 'Lite: no current sensor, no power');
  const setpoint = inFloor.features.find((f) => f.external_id.endsWith(':target-temperature'));
  assert.equal(setpoint.max, 28, 'the setpoint range is the thermostat one');
  assert.equal(setpoint.read_only, false);
});

test('the refresh is driven by the integration, not by Gladys polls', () => {
  for (const device of buildDiscoveredDevices(gladys, thermostats)) {
    assert.equal(device.should_poll, false);
    assert.equal(device.poll_frequency, undefined);
  }
});

test('the states of a reading are accepted by Gladys', async () => {
  const fresh = createFakeGladys();
  await fresh.publishStates(buildAllStates(fresh, thermostats));
  const id = thermostatIds(fresh, 'a1b2c3d4e5f6');
  assert.equal(fresh.fake.lastState(id.feature(FEATURE.TEMPERATURE)), 20.5);
  assert.equal(fresh.fake.lastState(id.feature(FEATURE.HUMIDITY)), 41);
  assert.equal(fresh.fake.lastState(id.feature(FEATURE.TARGET_TEMPERATURE)), 21);
  assert.equal(fresh.fake.lastState(id.feature(FEATURE.MODE)), THERMOSTAT_MODE.HEATING);
  assert.equal(
    fresh.fake.lastState(id.feature(FEATURE.OPERATING_STATE)),
    THERMOSTAT_OPERATING_STATE.HEATING,
  );
  assert.equal(fresh.fake.lastState(id.feature(FEATURE.POWER)), Math.round(0.4 * 240 * 6.2));
  const floor = thermostatIds(fresh, '0011223344aa').feature(FEATURE.FLOOR_TEMPERATURE);
  assert.equal(fresh.fake.lastState(floor), 26.5);
  const lite = thermostatIds(fresh, 'ffeeddccbbaa');
  assert.equal(fresh.fake.lastState(lite.feature(FEATURE.MODE)), THERMOSTAT_MODE.OFF);
});

test('a value the thermostat did not report is not published', () => {
  const states = buildAllStates(gladys, [toThermostat('abc', { Model: 'BB-V1-1' }, {})]);
  assert.deepEqual(states, []);
});

test('the operating state follows the relay, and is idle when off', () => {
  assert.equal(operatingState({ mode: 'heat', duty: 0.2 }), THERMOSTAT_OPERATING_STATE.HEATING);
  assert.equal(operatingState({ mode: 'heat', duty: 0 }), THERMOSTAT_OPERATING_STATE.IDLE);
  assert.equal(operatingState({ mode: 'off', duty: 0.2 }), THERMOSTAT_OPERATING_STATE.IDLE);
  assert.equal(operatingState({ mode: 'heat' }), undefined);
});

test('Gladys commands become Mysa commands', () => {
  const ids = thermostatIds(gladys, 'a1b2c3d4e5f6');
  const device = { external_id: ids.device };
  const on = (key) => ({ external_id: ids.feature(key) });
  assert.deepEqual(commandFor(gladys, device, on(FEATURE.TARGET_TEMPERATURE), 19.5), {
    id: 'a1b2c3d4e5f6',
    setpoint: 19.5,
  });
  assert.deepEqual(commandFor(gladys, device, on(FEATURE.MODE), THERMOSTAT_MODE.OFF), {
    id: 'a1b2c3d4e5f6',
    heat: false,
  });
  assert.deepEqual(commandFor(gladys, device, on(FEATURE.MODE), THERMOSTAT_MODE.HEATING), {
    id: 'a1b2c3d4e5f6',
    heat: true,
  });
  assert.throws(() => commandFor(gladys, device, on(FEATURE.MODE), THERMOSTAT_MODE.COOLING));
  assert.throws(() => commandFor(gladys, device, on(FEATURE.TEMPERATURE), 20), /read-only/);
  assert.throws(() => commandFor(gladys, device, on(FEATURE.TARGET_TEMPERATURE), 'abc'));
  assert.throws(() => commandFor(gladys, { external_id: 'ext:x:y' }, on(FEATURE.MODE), 1));
});
