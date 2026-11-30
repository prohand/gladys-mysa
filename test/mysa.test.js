import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MysaAuth, MysaAuthError, CLIENT_ID } from '../src/mysa/auth.js';
import { MysaClient, roundSetpoint, stateValue, toThermostat } from '../src/mysa/client.js';
import { createFakeMysa, legacyState } from './helpers/fake-mysa.js';

function connect(fake, { email = 'me@example.com', password = 'right-password', now } = {}) {
  const auth = new MysaAuth({ email, password, fetch: fake.fetch, now });
  return { auth, client: new MysaClient({ auth, fetch: fake.fetch }) };
}

test('the SRP sign-in gets an ID token the API accepts', async () => {
  const fake = createFakeMysa();
  const { client } = connect(fake);
  const thermostats = await client.getThermostats();
  assert.equal(fake.logins, 1);
  assert.equal(thermostats.length, 3);
  const initiate = fake.calls.find((call) => call.body?.AuthFlow === 'USER_SRP_AUTH');
  assert.equal(initiate.body.ClientId, CLIENT_ID);
  assert.equal(initiate.body.AuthParameters.USERNAME, 'me@example.com');
  assert.ok(
    !JSON.stringify(fake.calls).includes('right-password'),
    'the password never leaves the integration',
  );
});

test('a wrong password or an unknown e-mail is a MysaAuthError', async () => {
  await assert.rejects(
    connect(createFakeMysa(), { password: 'wrong' }).auth.getIdToken(),
    (err) => err instanceof MysaAuthError && err.code === 'NotAuthorizedException',
  );
  await assert.rejects(
    connect(createFakeMysa(), { email: 'other@example.com' }).auth.getIdToken(),
    (err) => err instanceof MysaAuthError && err.code === 'UserNotFoundException',
  );
});

test('the token is reused, then refreshed before it expires', async () => {
  const fake = createFakeMysa();
  let clock = 1_000_000;
  const { auth } = connect(fake, { now: () => clock });
  const first = await auth.getIdToken();
  assert.equal(await auth.getIdToken(), first);
  clock += 56 * 60 * 1000; // within the 5-minute margin of the one-hour token
  const second = await auth.getIdToken();
  assert.notEqual(second, first);
  assert.equal(fake.logins, 1);
  assert.equal(fake.refreshes, 1);
});

test('concurrent callers share one sign-in', async () => {
  const fake = createFakeMysa();
  const { auth } = connect(fake);
  await Promise.all([auth.getIdToken(), auth.getIdToken(), auth.getIdToken()]);
  assert.equal(fake.logins, 1);
});

test('a token refused by the API signs in again, once', async () => {
  const fake = createFakeMysa();
  const { client } = connect(fake);
  await client.getThermostats();
  fake.revokeTokens();
  await client.getThermostats();
  assert.ok(fake.refreshes + fake.logins >= 2);
});

test('a cloud outage is an error, not an auth error', async () => {
  const fake = createFakeMysa();
  const { client } = connect(fake);
  fake.down = true;
  await assert.rejects(
    client.getThermostats(),
    (err) => !(err instanceof MysaAuthError) && /HTTP 503/.test(err.message),
  );
});

test('only the electric heating thermostats are kept', async () => {
  const fake = createFakeMysa();
  const { client } = connect(fake);
  const thermostats = await client.getThermostats();
  assert.deepEqual(thermostats.map((t) => t.model).sort(), ['BB-V2-0', 'BB-V2-0-L', 'INF-V1-0']);
  assert.deepEqual(client.skippedModels, ['AC-V1-0']);
});

test('setpoint and mode go through the state update endpoint', async () => {
  const fake = createFakeMysa();
  const { client } = connect(fake);
  await client.setSetpoint('a1b2c3d4e5f6', 21.3);
  await client.setMode('a1b2c3d4e5f6', false);
  assert.deepEqual(fake.updates, [
    { id: 'a1b2c3d4e5f6', source: 3, targetHeat: { setpoint: 21.5 } },
    { id: 'a1b2c3d4e5f6', source: 3, modes: { mode: 0 } },
  ]);
});

test('a reading is parsed from the legacy state, whatever its quirks', () => {
  assert.equal(stateValue({ v: 21, t: 1 }), 21);
  assert.equal(stateValue(21), 21, 'a bare value');
  assert.equal(stateValue({ v: -1 }), undefined, '-1 means no value');
  assert.equal(stateValue(undefined), undefined);

  const thermostat = toThermostat(
    'abc',
    { Name: 'Kitchen', Model: 'BB-V2-0', MaxSetpoint: 25 },
    legacyState({ temperature: 19.5, setpoint: 20, duty: 50, current: 5, voltage: 240 }),
  );
  assert.equal(thermostat.name, 'Kitchen');
  assert.equal(thermostat.temperature, 19.5);
  assert.equal(thermostat.setpoint, 20);
  assert.equal(thermostat.mode, 'heat');
  assert.equal(thermostat.duty, 0.5, 'a percentage is read as a fraction');
  assert.equal(thermostat.power, 600);
  assert.equal(thermostat.minSetpoint, 5, 'default range');
  assert.equal(thermostat.maxSetpoint, 25);
  assert.equal(thermostat.connected, true);

  const empty = toThermostat('xyz', {}, {});
  assert.equal(empty.name, 'Mysa xyz');
  assert.equal(empty.mode, undefined);
  assert.equal(empty.connected, undefined);
  assert.equal(empty.power, undefined);
  assert.equal(toThermostat('off', {}, legacyState({ mode: 1 })).mode, 'off');
});

test('setpoints are rounded to the 0.5 °C grid of the thermostats', () => {
  assert.equal(roundSetpoint(21.24), 21);
  assert.equal(roundSetpoint(21.26), 21.5);
  assert.equal(roundSetpoint('19.8'), 20);
});
