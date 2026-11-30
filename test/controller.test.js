import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { MESSAGES, MysaController, OVERVIEW_WIDGET, TRIGGERS } from '../src/controller.js';
import { registerHandlers } from '../src/handlers.js';
import { FEATURE, THERMOSTAT_MODE, thermostatIds } from '../src/devices/thermostat.js';
import { createFakeMysa } from './helpers/fake-mysa.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const ACCOUNT = { email: 'me@example.com', password: 'right-password' };
const LIVING = 'a1b2c3d4e5f6';

/** The integration wired on a fake Gladys and a fake Mysa cloud, connected. */
async function setup(t, { config = ACCOUNT, mysa = createFakeMysa(), now } = {}) {
  const gladys = createFakeGladys({ config });
  const controller = new MysaController(gladys, {
    fetch: mysa.fetch,
    confirmDelayMs: 60_000,
    now,
  });
  registerHandlers(gladys, controller);
  await gladys.connect();
  t.after(() => controller.stop());
  return { gladys, controller, mysa };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('on connection, the thermostats are published with their states', async (t) => {
  const { gladys } = await setup(t);
  assert.equal(gladys.fake.discoveredDevices.length, 3, 'the mini-split is skipped');
  const ids = thermostatIds(gladys, LIVING);
  assert.equal(gladys.fake.lastState(ids.feature(FEATURE.TEMPERATURE)), 20.5);
  assert.deepEqual(gladys.fake.connectionStatus, { connected: true });
});

test('without an account, the status asks for one and nothing is read', async (t) => {
  const mysa = createFakeMysa();
  const { gladys } = await setup(t, { config: {}, mysa });
  assert.deepEqual(gladys.fake.connectionStatus, {
    connected: false,
    message: MESSAGES.MISSING_CREDENTIALS,
  });
  assert.equal(mysa.calls.length, 0);
});

test('a refused password is reported once, and not retried until the config changes', async (t) => {
  const mysa = createFakeMysa();
  const { gladys, controller } = await setup(t, {
    config: { ...ACCOUNT, password: 'wrong' },
    mysa,
  });
  assert.deepEqual(gladys.fake.connectionStatus, {
    connected: false,
    message: MESSAGES.INVALID_CREDENTIALS,
  });
  const calls = mysa.calls.length;
  await assert.rejects(controller.refresh());
  assert.equal(mysa.calls.length, calls, 'no new sign-in attempt');

  await gladys.fake.configUpdated(ACCOUNT);
  assert.deepEqual(gladys.fake.connectionStatus, { connected: true });
});

test('a cloud outage is reported, then cleared by the next good reading', async (t) => {
  const { gladys, controller, mysa } = await setup(t);
  mysa.down = true;
  await assert.rejects(controller.refresh());
  assert.deepEqual(gladys.fake.connectionStatus, {
    connected: false,
    message: MESSAGES.CLOUD_UNREACHABLE,
  });
  mysa.down = false;
  await controller.refresh();
  assert.deepEqual(gladys.fake.connectionStatus, { connected: true });
});

test('a setpoint set in Gladys reaches the thermostat and is published at once', async (t) => {
  const { gladys, mysa } = await setup(t);
  const ids = thermostatIds(gladys, LIVING);
  const device = gladys.fake.discoveredDevices.find((d) => d.external_id === ids.device);
  const feature = device.features.find(
    (f) => f.external_id === ids.feature(FEATURE.TARGET_TEMPERATURE),
  );
  const ack = await gladys.fake.setValue(device, feature, 18.2);
  assert.deepEqual(ack, { success: true });
  assert.deepEqual(mysa.updates.at(-1), { id: LIVING, source: 3, targetHeat: { setpoint: 18 } });
  assert.equal(gladys.fake.lastState(feature.external_id), 18);
});

test('a setpoint outside the thermostat range is clamped', async (t) => {
  const { controller, mysa } = await setup(t);
  assert.equal(await controller.setSetpoint(LIVING, 45), 30);
  assert.equal(await controller.setSetpoint(LIVING, 1), 5);
  assert.equal(mysa.updates.at(-1).targetHeat.setpoint, 5);
});

test('the mode set in Gladys turns the heating off and on', async (t) => {
  const { gladys, mysa } = await setup(t);
  const ids = thermostatIds(gladys, LIVING);
  const device = { external_id: ids.device };
  const feature = { external_id: ids.feature(FEATURE.MODE) };
  await gladys.fake.setValue(device, feature, THERMOSTAT_MODE.OFF);
  assert.deepEqual(mysa.updates.at(-1).modes, { mode: 0 });
  assert.equal(gladys.fake.lastState(feature.external_id), THERMOSTAT_MODE.OFF);
  assert.equal(gladys.fake.lastState(ids.feature(FEATURE.POWER)), 0);
  await gladys.fake.setValue(device, feature, THERMOSTAT_MODE.HEATING);
  assert.deepEqual(mysa.updates.at(-1).modes, { mode: 4 });

  const refused = await gladys.fake.setValue(device, feature, THERMOSTAT_MODE.COOLING);
  assert.equal(refused.success, false);
});

test('a thermostat going offline then online fires connection_changed', async (t) => {
  const { gladys, controller, mysa } = await setup(t);
  mysa.states[LIVING].Connected = { v: false };
  await controller.refresh();
  mysa.states[LIVING].Connected = { v: true };
  await controller.refresh();
  const events = gladys.fake.sceneEvents.filter((e) => e.key === TRIGGERS.CONNECTION_CHANGED);
  const device = thermostatIds(gladys, LIVING).device;
  assert.deepEqual(
    events.map((e) => e.data),
    [
      { device, status: 'offline', device_name: 'Living room' },
      { device, status: 'online', device_name: 'Living room' },
    ],
  );
});

test('a setpoint changed outside Gladys fires setpoint_changed, not the Gladys ones', async (t) => {
  const { gladys, controller, mysa } = await setup(t);
  mysa.states[LIVING].SetPoint = { v: 23.5 };
  await controller.refresh();
  const events = gladys.fake.sceneEvents.filter((e) => e.key === TRIGGERS.SETPOINT_CHANGED);
  assert.deepEqual(events.at(-1).data, {
    device: thermostatIds(gladys, LIVING).device,
    setpoint: 23.5,
    previous_setpoint: 21,
    device_name: 'Living room',
  });

  // The echo of a Gladys command never fires: a scene could loop on it.
  await controller.setSetpoint(LIVING, 19);
  await controller.refresh();
  assert.equal(
    gladys.fake.sceneEvents.filter((e) => e.key === TRIGGERS.SETPOINT_CHANGED).length,
    1,
  );
});

test('the first reading fires no event', async (t) => {
  const { gladys } = await setup(t);
  assert.deepEqual(gladys.fake.sceneEvents, []);
});

test('scene event data only carries keys the trigger declares', async (t) => {
  const { gladys, controller, mysa } = await setup(t);
  mysa.states[LIVING].Connected = { v: false };
  mysa.states[LIVING].SetPoint = { v: 16 };
  await controller.refresh();
  assert.equal(gladys.fake.sceneEvents.length, 2);
  for (const { key, data } of gladys.fake.sceneEvents) {
    const trigger = manifest.scene_triggers.find((entry) => entry.key === key);
    const declared = [...trigger.fields, ...trigger.variables].map((entry) => entry.key);
    for (const dataKey of Object.keys(data)) {
      assert.ok(declared.includes(dataKey), `${key}: data.${dataKey} is not declared`);
    }
  }
});

test('the widget is nudged when a reading changes, not when nothing moved', async (t) => {
  const { gladys, controller, mysa } = await setup(t);
  const before = gladys.fake.widgetRefreshes.length;
  await controller.refresh();
  assert.equal(gladys.fake.widgetRefreshes.length, before, 'nothing moved');
  mysa.states[LIVING].CorrectedTemp = { v: 21.7 };
  await controller.refresh();
  assert.deepEqual(gladys.fake.widgetRefreshes.slice(before), [OVERVIEW_WIDGET]);
});

test('a new thermostat in the account is published at the next reading', async (t) => {
  const { gladys, controller, mysa } = await setup(t);
  mysa.devices.cafe00000001 = { Id: 'cafe00000001', Name: 'Office', Model: 'BB-V1-1' };
  await controller.refresh();
  assert.equal(gladys.fake.discoveredDevices.length, 4);
});

test('the refresh loop reads the cloud at the configured interval', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const { mysa } = await setup(t, { config: { ...ACCOUNT, poll_frequency: 300 } });
  const reads = () => mysa.calls.filter((call) => call.url.endsWith('/devices/state')).length;
  assert.equal(reads(), 1);
  t.mock.timers.tick(299_000);
  await flush();
  assert.equal(reads(), 1);
  t.mock.timers.tick(1_000);
  await flush();
  await flush();
  assert.equal(reads(), 2);
});

test('a scan request publishes the thermostats again', async (t) => {
  const { gladys } = await setup(t);
  const publications = gladys.fake.requests.filter((r) => r.path === '/discovered_device').length;
  await gladys.fake.scanRequest();
  assert.equal(
    gladys.fake.requests.filter((r) => r.path === '/discovered_device').length,
    publications + 1,
  );
});

test('the test_connection action says how many thermostats were found', async (t) => {
  const { gladys } = await setup(t);
  const ack = await gladys.fake.action('test_connection', {});
  assert.equal(ack.success, true);
  assert.match(ack.data.message.en, /3 thermostat/);
  assert.match(ack.data.message.fr, /3 thermostat/);
});

test('the test_connection action reports a refused password', async (t) => {
  const { gladys } = await setup(t, { config: { ...ACCOUNT, password: 'wrong' } });
  const ack = await gladys.fake.action('test_connection', {});
  assert.equal(ack.success, false);
  assert.match(ack.error, /NotAuthorizedException/);
});
