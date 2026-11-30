// -----------------------------------------------------------------------------
// An in-memory Mysa cloud, served through a `fetch` stand-in: the Cognito
// sign-in (a real SRP server side, which only knows the password verifier)
// and the REST API of the thermostats. No network.
// -----------------------------------------------------------------------------

import { createHash, createHmac, randomBytes } from 'node:crypto';
import { N, g, k, modPow, padHex, passwordHash } from '../../src/mysa/srp.js';

const POOL_NAME = 'GUFWfhI7g';
const hexHash = (hex) => createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex');

function json(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

/** A legacy state field, as the API returns it. */
const field = (v) => ({ v, t: 1764489600 });

export function legacyState({
  temperature = 20.5,
  humidity = 41,
  setpoint = 21,
  mode = 3,
  duty = 0.4,
  current = 6.2,
  voltage = 240,
  connected = true,
  floor,
} = {}) {
  return {
    CorrectedTemp: field(temperature),
    SensorTemp: field(temperature + 1.5),
    Humidity: field(humidity),
    SetPoint: field(setpoint),
    TstatMode: field(mode),
    Duty: field(duty),
    Current: field(current),
    Voltage: field(voltage),
    Connected: field(connected),
    ...(floor === undefined ? {} : { Infloor: field(floor) }),
  };
}

export function createFakeMysa({
  email = 'me@example.com',
  password = 'right-password',
  devices = {
    a1b2c3d4e5f6: { Id: 'a1b2c3d4e5f6', Name: 'Living room', Model: 'BB-V2-0', Voltage: 240 },
    '0011223344aa': {
      Id: '0011223344aa',
      Name: 'Bathroom',
      Model: 'INF-V1-0',
      MinSetpoint: 5,
      MaxSetpoint: 28,
    },
    ffeeddccbbaa: { Id: 'ffeeddccbbaa', Name: 'Bedroom', Model: 'BB-V2-0-L' },
    ac0000000001: { Id: 'ac0000000001', Name: 'Mini-split', Model: 'AC-V1-0' },
  },
  states = {
    a1b2c3d4e5f6: legacyState(),
    '0011223344aa': legacyState({ temperature: 22, setpoint: 23, floor: 26.5, duty: 0 }),
    ffeeddccbbaa: legacyState({ temperature: 18, setpoint: 17, mode: 1, duty: 0 }),
    ac0000000001: legacyState(),
  },
} = {}) {
  const userId = 'user-id-for-srp';
  const saltHex = randomBytes(16).toString('hex');
  const verifier = modPow(g, passwordHash(POOL_NAME, userId, password, saltHex), N);
  let session = null;
  let tokenCounter = 0;
  const validTokens = new Set();

  const fake = {
    devices,
    states,
    calls: [],
    updates: [],
    logins: 0,
    refreshes: 0,
    // Set to make the next REST calls fail like a cloud outage.
    down: false,
    revokeTokens() {
      validTokens.clear();
    },
  };

  const issueToken = () => {
    tokenCounter += 1;
    const token = `id-token-${tokenCounter}`;
    validTokens.add(token);
    return token;
  };

  function cognito(action, body) {
    if (action === 'InitiateAuth' && body.AuthFlow === 'USER_SRP_AUTH') {
      if (body.AuthParameters.USERNAME !== email) {
        return json(400, { __type: 'UserNotFoundException', message: 'User does not exist.' });
      }
      const b = BigInt(`0x${randomBytes(128).toString('hex')}`) % N;
      const B = (k * verifier + modPow(g, b, N)) % N;
      const secretBlock = randomBytes(32).toString('base64');
      session = { A: BigInt(`0x${body.AuthParameters.SRP_A}`), b, B, secretBlock };
      return json(200, {
        ChallengeName: 'PASSWORD_VERIFIER',
        ChallengeParameters: {
          SALT: saltHex,
          SRP_B: B.toString(16),
          SECRET_BLOCK: secretBlock,
          USERNAME: userId,
          USER_ID_FOR_SRP: userId,
        },
      });
    }
    if (action === 'RespondToAuthChallenge') {
      const { A, b, B, secretBlock } = session;
      const u = BigInt(`0x${hexHash(padHex(A) + padHex(B))}`);
      const S = modPow(A * modPow(verifier, u, N), b, N);
      const prk = createHmac('sha256', Buffer.from(padHex(u), 'hex'))
        .update(Buffer.from(padHex(S), 'hex'))
        .digest();
      const key = createHmac('sha256', prk)
        .update(Buffer.concat([Buffer.from('Caldera Derived Key'), Buffer.from([1])]))
        .digest()
        .subarray(0, 16);
      const responses = body.ChallengeResponses;
      const expected = createHmac('sha256', key)
        .update(
          Buffer.concat([
            Buffer.from(POOL_NAME),
            Buffer.from(userId),
            Buffer.from(secretBlock, 'base64'),
            Buffer.from(responses.TIMESTAMP),
          ]),
        )
        .digest('base64');
      if (responses.PASSWORD_CLAIM_SIGNATURE !== expected) {
        return json(400, {
          __type: 'NotAuthorizedException',
          message: 'Incorrect username or password.',
        });
      }
      fake.logins += 1;
      return json(200, {
        AuthenticationResult: {
          IdToken: issueToken(),
          RefreshToken: 'refresh-token',
          ExpiresIn: 3600,
        },
      });
    }
    if (action === 'InitiateAuth' && body.AuthFlow === 'REFRESH_TOKEN_AUTH') {
      if (body.AuthParameters.REFRESH_TOKEN !== 'refresh-token') {
        return json(400, { __type: 'NotAuthorizedException', message: 'Invalid Refresh Token' });
      }
      fake.refreshes += 1;
      return json(200, { AuthenticationResult: { IdToken: issueToken(), ExpiresIn: 3600 } });
    }
    return json(400, { __type: 'InvalidParameterException' });
  }

  function api(method, path, headers, body) {
    if (fake.down) {
      return json(503, {});
    }
    if (!validTokens.has(headers.authorization)) {
      return json(401, { message: 'Unauthorized' });
    }
    if (method === 'GET' && path === '/devices') {
      return json(200, { DevicesObj: fake.devices });
    }
    if (method === 'GET' && path === '/devices/state') {
      return json(200, { DeviceStatesObj: fake.states });
    }
    const update = path.match(/^\/state\/([^/]+)\/update$/);
    if (method === 'POST' && update) {
      const id = decodeURIComponent(update[1]);
      if (!body.source) {
        return json(400, { message: 'source is required' });
      }
      fake.updates.push({ id, ...body });
      const state = fake.states[id];
      if (body.targetHeat) {
        state.SetPoint = field(body.targetHeat.setpoint);
      }
      if (body.modes) {
        state.TstatMode = field(body.modes.mode === 4 ? 3 : 1);
      }
      return json(200, { message: `Successfully updated state for device ${id}` });
    }
    return json(404, {});
  }

  fake.fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    const headers = init.headers ?? {};
    fake.calls.push({ url, method: init.method ?? 'GET', body });
    if (url.startsWith('https://cognito-idp.us-east-1.amazonaws.com/')) {
      return cognito(headers['X-Amz-Target'].split('.').pop(), body);
    }
    const { pathname } = new URL(url);
    return api(init.method ?? 'GET', pathname, headers, body);
  };

  return fake;
}
