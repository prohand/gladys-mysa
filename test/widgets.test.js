import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { MysaController } from '../src/controller.js';
import { registerHandlers } from '../src/handlers.js';
import { OVERVIEW_ACTIONS, OVERVIEW_WIDGET, buildOverview } from '../src/widgets.js';
import { toThermostat } from '../src/mysa/client.js';
import { createFakeMysa, legacyState } from './helpers/fake-mysa.js';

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

const statusOf = (content) => content.components.find((c) => c.type === 'status');

test('the overview is rendered exactly as sent, in metric and in US units', async (t) => {
  const { gladys } = await setup(t);
  for (const units of ['metric', 'us']) {
    const ack = await gladys.fake.widgetGet(OVERVIEW_WIDGET, { units });
    assert.equal(ack.success, true);
    // [] = nothing the core would drop, truncate or trim to the content budget.
    assert.deepEqual(validateWidgetContent(ack.data.content), []);
  }
});

test('the overview shows one row per thermostat, colored by its state', async (t) => {
  const { gladys } = await setup(t);
  const ack = await gladys.fake.widgetGet(OVERVIEW_WIDGET);
  const content = ack.data.content;
  const rows = statusOf(content).items;
  assert.deepEqual(
    rows.map((row) => row.label),
    ['Living room', 'Bathroom', 'Bedroom'],
  );
  assert.equal(rows[0].value, '20.5° → 21°');
  assert.equal(rows[0].color, 'warning', 'heating');
  assert.equal(rows[1].color, 'success', 'idle');
  assert.equal(rows[2].color, 'neutral', 'off');
  const heating = content.components.find((c) => c.type === 'value' && c.icon === 'zap');
  assert.equal(heating.value, '1/3');
});

test('an offline thermostat and Fahrenheit are shown as such', () => {
  const offline = toThermostat('a', { Name: 'Garage' }, legacyState({ connected: false }));
  const online = toThermostat(
    'b',
    { Name: 'Hall' },
    legacyState({ temperature: 20, setpoint: 21 }),
  );
  const content = buildOverview([offline, online], { units: 'us' });
  const [garage, hall] = statusOf(content).items;
  assert.equal(garage.color, 'danger');
  assert.equal(garage.value.en, 'Offline');
  assert.equal(hall.value, '68° → 69.8°');
  assert.deepEqual(validateWidgetContent(content), []);
});

test('an account without thermostats shows a short explanation', () => {
  const content = buildOverview([]);
  assert.equal(content.components[0].type, 'text');
  assert.deepEqual(validateWidgetContent(content), []);
});

test('the refresh button reads the cloud again', async (t) => {
  const { gladys, mysa } = await setup(t);
  const reads = mysa.calls.length;
  const ack = await gladys.fake.widgetAction(OVERVIEW_WIDGET, OVERVIEW_ACTIONS.REFRESH, {});
  assert.equal(ack.success, true);
  assert.ok(mysa.calls.length > reads);
});

test('the "set all" button sets every thermostat, converting °F', async (t) => {
  const { gladys, mysa } = await setup(t);
  const ack = await gladys.fake.widgetAction(
    OVERVIEW_WIDGET,
    OVERVIEW_ACTIONS.SET_ALL,
    { unit: 'fahrenheit' },
    { settings: {}, values: { temperature: 68 } },
  );
  assert.equal(ack.success, true);
  assert.deepEqual(
    mysa.updates.map((u) => u.targetHeat.setpoint),
    [20, 20, 20],
  );
  const toast = ack.data.message;
  assert.ok(toast.en.length <= 200);
});

test('the "set all" button refuses a tap without the form values', async (t) => {
  const { gladys, mysa } = await setup(t);
  const ack = await gladys.fake.widgetAction(OVERVIEW_WIDGET, OVERVIEW_ACTIONS.SET_ALL, {});
  assert.equal(ack.success, false);
  assert.deepEqual(mysa.updates, []);
});

test('an unknown widget action fails, so the user sees the error', async (t) => {
  const { gladys } = await setup(t);
  const ack = await gladys.fake.widgetAction(OVERVIEW_WIDGET, 'unknown', {});
  assert.equal(ack.success, false);
  assert.match(ack.error, /Unknown widget action/);
});
