import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import {
  N,
  g,
  k,
  cognitoTimestamp,
  createEphemeral,
  modPow,
  padHex,
  passwordAuthenticationKey,
  passwordHash,
  passwordVerifierResponses,
} from '../src/mysa/srp.js';

const hexHash = (hex) => createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex');

// Plays the Cognito side of SRP-6a: it stores the verifier v = g^x and
// derives the same session key from A, b and v, never from the password.
function fakeServer({ poolName, userId, password }) {
  const saltHex = randomBytes(16).toString('hex');
  const v = modPow(g, passwordHash(poolName, userId, password, saltHex), N);
  const b = BigInt(`0x${randomBytes(128).toString('hex')}`) % N;
  const B = (k * v + modPow(g, b, N)) % N;
  return {
    saltHex,
    BHex: B.toString(16),
    sessionKey(A) {
      const u = BigInt(`0x${hexHash(padHex(A) + padHex(B))}`);
      const S = modPow(A * modPow(v, u, N), b, N);
      const prk = createHmac('sha256', Buffer.from(padHex(u), 'hex'))
        .update(Buffer.from(padHex(S), 'hex'))
        .digest();
      return createHmac('sha256', prk)
        .update(Buffer.concat([Buffer.from('Caldera Derived Key'), Buffer.from([1])]))
        .digest()
        .subarray(0, 16);
    },
  };
}

test('padHex mirrors Java BigInteger.toByteArray', () => {
  assert.equal(padHex(20n), '14');
  assert.equal(padHex(236n), '00ec');
  assert.equal(padHex(200n), '00c8');
  assert.equal(padHex(0xabcn), '0abc');
});

test('modPow matches the naive computation', () => {
  assert.equal(modPow(4n, 13n, 497n), 445n);
  assert.equal(modPow(-3n, 3n, 7n), 1n); // (-27) mod 7
});

test('the timestamp follows the Cognito format, day not padded', () => {
  assert.equal(cognitoTimestamp(new Date('2026-11-03T08:05:09Z')), 'Tue Nov 3 08:05:09 UTC 2026');
});

test('the client derives the same key as a server knowing only the verifier', () => {
  const account = { poolName: 'GUFWfhI7g', userId: 'b2c4-user-id', password: 'p4ssw0rd!' };
  const server = fakeServer(account);
  const ephemeral = createEphemeral();
  const clientKey = passwordAuthenticationKey(ephemeral, {
    ...account,
    saltHex: server.saltHex,
    BHex: server.BHex,
  });
  assert.deepEqual(clientKey, server.sessionKey(ephemeral.A));
});

test('a wrong password derives another key', () => {
  const account = { poolName: 'pool', userId: 'user', password: 'right' };
  const server = fakeServer(account);
  const ephemeral = createEphemeral();
  const clientKey = passwordAuthenticationKey(ephemeral, {
    ...account,
    password: 'wrong',
    saltHex: server.saltHex,
    BHex: server.BHex,
  });
  assert.notDeepEqual(clientKey, server.sessionKey(ephemeral.A));
});

test('a zero B is refused', () => {
  assert.throws(
    () =>
      passwordAuthenticationKey(createEphemeral(), {
        poolName: 'p',
        userId: 'u',
        password: 'x',
        saltHex: '01',
        BHex: N.toString(16),
      }),
    /B is zero/,
  );
});

test('the challenge responses carry a signature the server can check', () => {
  const account = { poolName: 'pool', userId: 'user-42', password: 'secret' };
  const server = fakeServer(account);
  const ephemeral = createEphemeral();
  const secretBlock = randomBytes(64).toString('base64');
  const now = new Date('2026-01-15T23:59:01Z');
  const responses = passwordVerifierResponses(ephemeral, {
    poolName: account.poolName,
    password: account.password,
    now,
    challenge: {
      USER_ID_FOR_SRP: account.userId,
      SALT: server.saltHex,
      SRP_B: server.BHex,
      SECRET_BLOCK: secretBlock,
    },
  });
  assert.equal(responses.USERNAME, 'user-42');
  assert.equal(responses.PASSWORD_CLAIM_SECRET_BLOCK, secretBlock);
  assert.equal(responses.TIMESTAMP, 'Thu Jan 15 23:59:01 UTC 2026');
  const expected = createHmac('sha256', server.sessionKey(ephemeral.A))
    .update(
      Buffer.concat([
        Buffer.from('pool'),
        Buffer.from('user-42'),
        Buffer.from(secretBlock, 'base64'),
        Buffer.from(responses.TIMESTAMP),
      ]),
    )
    .digest('base64');
  assert.equal(responses.PASSWORD_CLAIM_SIGNATURE, expected);
});
