import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { MysaController } from '../src/controller.js';
import { registerHandlers } from '../src/handlers.js';
import { thermostatIds } from '../src/devices/thermostat.js';
import { createFakeMysa } from './helpers/fake-mysa.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const declarationOf = (key) => manifest.scene_actions.find((entry) => entry.key === key);
const outputKeys = (key) => declarationOf(key).outputs.map((output) => output.key);

async function setup(t) {
  const mysa = createFakeMysa();
  const gladys = createFakeGladys({
    config: { email: 'me@example.com', password: 'right-password' },
  });
  const controller = new MysaController(gladys, { fetch: mysa.fetch, confirmDelayMs: 60_000 });
  registerHandlers(gladys, controller);
  await gladys.connect();
  t.after(() => controller.stop());
  return { gladys, mysa };
}

test('refresh_thermostats reads the cloud and returns the declared outputs', async (t) => {
  const { gladys, mysa } = await setup(t);
  const reads = mysa.calls.length;
  const ack = await gladys.fake.sceneAction('refresh_thermostats', {});
  assert.equal(ack.success, true);
  assert.ok(mysa.calls.length > reads, 'the cloud was read again');
  assert.deepEqual(ack.data.outputs, { thermostats: 3, online: 3, heating: 1 });
  assert.deepEqual(Object.keys(ack.data.outputs).sort(), outputKeys('refresh_thermostats').sort());
});

test('set_temperature without devices sets every thermostat', async (t) => {
  const { gladys, mysa } = await setup(t);
  const ack = await gladys.fake.sceneAction('set_temperature', { temperature: 17 });
  assert.equal(ack.success, true);
  assert.deepEqual(ack.data.outputs, { updated: 3 });
  assert.deepEqual(
    mysa.updates.map((u) => u.targetHeat.setpoint),
    [17, 17, 17],
  );
});

test('set_temperature on chosen devices only sets those', async (t) => {
  const { gladys, mysa } = await setup(t);
  const bathroom = thermostatIds(gladys, '0011223344aa').device;
  const ack = await gladys.fake.sceneAction('set_temperature', {
    devices: [bathroom],
    temperature: 24,
  });
  assert.deepEqual(ack.data.outputs, { updated: 1 });
  assert.deepEqual(mysa.updates, [{ id: '0011223344aa', source: 3, targetHeat: { setpoint: 24 } }]);
});

test('set_temperature fails on an unknown device or a missing temperature', async (t) => {
  const { gladys } = await setup(t);
  const unknown = await gladys.fake.sceneAction('set_temperature', {
    devices: ['ext:test-integration:thermostat:nope'],
    temperature: 20,
  });
  assert.equal(unknown.success, false);
  const missing = await gladys.fake.sceneAction('set_temperature', {});
  assert.equal(missing.success, false);
});

test('set_heating turns the chosen thermostats off, then on', async (t) => {
  const { gladys, mysa } = await setup(t);
  const living = thermostatIds(gladys, 'a1b2c3d4e5f6').device;
  const off = await gladys.fake.sceneAction('set_heating', { devices: living, mode: 'off' });
  assert.deepEqual(off.data.outputs, { updated: 1 });
  assert.deepEqual(mysa.updates.at(-1), { id: 'a1b2c3d4e5f6', source: 3, modes: { mode: 0 } });
  const on = await gladys.fake.sceneAction('set_heating', { mode: 'heat' });
  assert.deepEqual(on.data.outputs, { updated: 3 });
  assert.deepEqual(mysa.updates.at(-1).modes, { mode: 4 });
  assert.deepEqual(outputKeys('set_heating'), ['updated']);
});

test('scene actions never fire a scene trigger', async (t) => {
  const { gladys } = await setup(t);
  await gladys.fake.sceneAction('set_temperature', { temperature: 19 });
  await gladys.fake.sceneAction('refresh_thermostats', {});
  assert.deepEqual(gladys.fake.sceneEvents, [], 'a scene bound to a trigger would loop');
});
