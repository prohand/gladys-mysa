// -----------------------------------------------------------------------------
// AWS Cognito Secure Remote Password (USER_SRP_AUTH), client side.
//
// The Mysa account lives in an AWS Cognito user pool whose app client only
// accepts the SRP flow (the password never leaves the integration). This is a
// dependency-free port of the algorithm of `amazon-cognito-identity-js`
// (AuthenticationHelper.js and CognitoUser.js), on native BigInt and
// node:crypto: same group, same padding, same key derivation, same signature.
// -----------------------------------------------------------------------------

import { createHash, createHmac, randomBytes } from 'node:crypto';

// RFC 5054 3072-bit group, the one Cognito uses.
const N_HEX =
  'FFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD129024E088A67CC74020BBEA63B139B22514A08798E3404DD' +
  'EF9519B3CD3A431B302B0A6DF25F14374FE1356D6D51C245E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7ED' +
  'EE386BFB5A899FA5AE9F24117C4B1FE649286651ECE45B3DC2007CB8A163BF0598DA48361C55D39A69163FA8FD24CF5F' +
  '83655D23DCA3AD961C62F356208552BB9ED529077096966D670C354E4ABC9804F1746C08CA18217C32905E462E36CE3B' +
  'E39E772C180E86039B2783A2EC07A28FB5C55DF06F4C52C9DE2BCBF6955817183995497CEA956AE515D2261898FA0510' +
  '15728E5A8AAAC42DAD33170D04507A33A85521ABDF1CBA64ECFB850458DBEF0A8AEA71575D060C7DB3970F85A6E1E4C7' +
  'ABF5AE8CDB0933D71E8C94E04A25619DCEE3D2261AD2EE6BF12FFA06D98A0864D87602733EC86A64521F2B18177B200C' +
  'BBE117577A615D6C770988C0BAD946E208E24FA074E5AB3143DB5BFCE0FD108E4B82D120A93AD2CAFFFFFFFFFFFFFFFF';

export const N = BigInt(`0x${N_HEX}`);
export const g = 2n;

const INFO = Buffer.concat([Buffer.from('Caldera Derived Key', 'utf8'), Buffer.from([1])]);
const WEEK_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Modular exponentiation on BigInt (square and multiply). */
export function modPow(base, exponent, modulus) {
  let result = 1n;
  let b = ((base % modulus) + modulus) % modulus;
  let e = exponent;
  while (e > 0n) {
    if (e & 1n) {
      result = (result * b) % modulus;
    }
    b = (b * b) % modulus;
    e >>= 1n;
  }
  return result;
}

/**
 * Even-length hex of a non-negative integer, with a leading 00 when the most
 * significant bit is set (Java BigInteger.toByteArray, what Cognito hashes).
 */
export function padHex(value) {
  let hex = value.toString(16);
  if (hex.length % 2 !== 0) {
    hex = `0${hex}`;
  }
  return /^[89a-f]/i.test(hex) ? `00${hex}` : hex;
}

const sha256Hex = (buffer) => createHash('sha256').update(buffer).digest('hex');
const hexHash = (hex) => sha256Hex(Buffer.from(hex, 'hex'));
const toBigInt = (hex) => BigInt(`0x${hex}`);

export const k = toBigInt(hexHash(`${padHex(N)}${padHex(g)}`));

/** Cognito's timestamp format: `Mon Nov 3 08:05:09 UTC 2026` (day not padded). */
export function cognitoTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${WEEK_DAYS[date.getUTCDay()]} ${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()} ` +
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())} ` +
    `UTC ${date.getUTCFullYear()}`
  );
}

/** The client's ephemeral secret `a` and public value `A`. */
export function createEphemeral(random = randomBytes(128)) {
  const a = toBigInt(random.toString('hex')) % N;
  return { a, A: modPow(g, a, N) };
}

/** Salted password hash x = H(salt | H(poolName | userId | ":" | password)). */
export function passwordHash(poolName, userId, password, saltHex) {
  const inner = sha256Hex(Buffer.from(`${poolName}${userId}:${password}`, 'utf8'));
  return toBigInt(hexHash(padHex(toBigInt(saltHex)) + inner));
}

/**
 * The 16-byte key both sides derive, from the server challenge.
 * @returns {Buffer}
 */
export function passwordAuthenticationKey({ a, A }, { poolName, userId, password, saltHex, BHex }) {
  const B = toBigInt(BHex);
  if (B % N === 0n) {
    throw new Error('Invalid SRP challenge (B is zero)');
  }
  const u = toBigInt(hexHash(padHex(A) + padHex(B)));
  if (u === 0n) {
    throw new Error('Invalid SRP challenge (u is zero)');
  }
  const x = passwordHash(poolName, userId, password, saltHex);
  const S = modPow(B - k * modPow(g, x, N), a + u * x, N);
  const prk = createHmac('sha256', Buffer.from(padHex(u), 'hex'))
    .update(Buffer.from(padHex(S), 'hex'))
    .digest();
  return createHmac('sha256', prk).update(INFO).digest().subarray(0, 16);
}

/**
 * The PASSWORD_VERIFIER challenge responses.
 * @param {{ a: bigint, A: bigint }} ephemeral
 * @param {{ poolName: string, password: string, challenge: Record<string, string>, now?: Date }} input
 */
export function passwordVerifierResponses(ephemeral, { poolName, password, challenge, now }) {
  const userId = challenge.USER_ID_FOR_SRP;
  const key = passwordAuthenticationKey(ephemeral, {
    poolName,
    userId,
    password,
    saltHex: challenge.SALT,
    BHex: challenge.SRP_B,
  });
  const timestamp = cognitoTimestamp(now);
  const signature = createHmac('sha256', key)
    .update(
      Buffer.concat([
        Buffer.from(poolName, 'utf8'),
        Buffer.from(userId, 'utf8'),
        Buffer.from(challenge.SECRET_BLOCK, 'base64'),
        Buffer.from(timestamp, 'utf8'),
      ]),
    )
    .digest('base64');
  return {
    USERNAME: userId,
    PASSWORD_CLAIM_SECRET_BLOCK: challenge.SECRET_BLOCK,
    TIMESTAMP: timestamp,
    PASSWORD_CLAIM_SIGNATURE: signature,
  };
}
