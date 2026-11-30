// -----------------------------------------------------------------------------
// Mysa account sign-in (AWS Cognito user pool of the Mysa app).
//
// The pool only enables USER_SRP_AUTH (USER_PASSWORD_AUTH is refused) and
// REFRESH_TOKEN_AUTH. The ID token, sent raw in the `authorization` header,
// opens the Mysa REST API; it lasts one hour and is refreshed shortly before,
// with a full sign-in again when the refresh token is refused.
// -----------------------------------------------------------------------------

import { createEphemeral, passwordVerifierResponses } from './srp.js';

export const COGNITO_REGION = 'us-east-1';
export const USER_POOL_ID = 'us-east-1_GUFWfhI7g';
// App client of the current Mysa mobile app (no client secret).
export const CLIENT_ID = '6cktj934gasnc72f7jo2cmf6rt';
const COGNITO_URL = `https://cognito-idp.${COGNITO_REGION}.amazonaws.com/`;
const POOL_NAME = USER_POOL_ID.split('_')[1];

// Refresh the token this long before it expires.
const EXPIRY_MARGIN_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15_000;

/** The account was refused: wrong e-mail or password, unconfirmed account... */
export class MysaAuthError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'MysaAuthError';
    this.code = code;
  }
}

const CREDENTIAL_ERRORS = new Set([
  'NotAuthorizedException',
  'UserNotFoundException',
  'UserNotConfirmedException',
  'PasswordResetRequiredException',
]);

export class MysaAuth {
  /**
   * @param {{ email: string, password: string, fetch?: typeof fetch, now?: () => number }} options
   */
  constructor({ email, password, fetch = globalThis.fetch, now = Date.now }) {
    this.email = email;
    this.password = password;
    this.fetch = fetch;
    this.now = now;
    this.idToken = null;
    this.refreshToken = null;
    this.expiresAt = 0;
    this.pending = null;
  }

  async cognito(action, body) {
    const response = await this.fetch(COGNITO_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-amz-json-1.1',
        'X-Amz-Target': `AWSCognitoIdentityProviderService.${action}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const code =
        String(data.__type ?? '')
          .split('#')
          .pop() || `HTTP ${response.status}`;
      // Cognito messages never echo the password: safe to surface.
      const message = `Mysa sign-in failed (${code}${data.message ? `: ${data.message}` : ''})`;
      if (CREDENTIAL_ERRORS.has(code)) {
        throw new MysaAuthError(message, code);
      }
      throw new Error(message);
    }
    return data;
  }

  /** Full sign-in with the e-mail and password (SRP). */
  async login() {
    const ephemeral = createEphemeral();
    const init = await this.cognito('InitiateAuth', {
      AuthFlow: 'USER_SRP_AUTH',
      ClientId: CLIENT_ID,
      AuthParameters: { USERNAME: this.email, SRP_A: ephemeral.A.toString(16) },
      ClientMetadata: {},
    });
    if (init.ChallengeName !== 'PASSWORD_VERIFIER') {
      throw new MysaAuthError(
        `Unsupported Mysa sign-in challenge: ${init.ChallengeName}`,
        'Challenge',
      );
    }
    const challengeResponses = passwordVerifierResponses(ephemeral, {
      poolName: POOL_NAME,
      password: this.password,
      challenge: init.ChallengeParameters,
    });
    const result = await this.cognito('RespondToAuthChallenge', {
      ChallengeName: 'PASSWORD_VERIFIER',
      ClientId: CLIENT_ID,
      ChallengeResponses: challengeResponses,
      ...(init.Session ? { Session: init.Session } : {}),
    });
    if (!result.AuthenticationResult) {
      // MFA and other challenges: not offered by the Mysa app.
      throw new MysaAuthError(
        `Unsupported Mysa sign-in challenge: ${result.ChallengeName}`,
        'Challenge',
      );
    }
    this.store(result.AuthenticationResult);
  }

  async refresh() {
    const result = await this.cognito('InitiateAuth', {
      AuthFlow: 'REFRESH_TOKEN_AUTH',
      ClientId: CLIENT_ID,
      AuthParameters: { REFRESH_TOKEN: this.refreshToken },
    });
    this.store(result.AuthenticationResult);
  }

  store({ IdToken, RefreshToken, ExpiresIn }) {
    this.idToken = IdToken;
    // A refresh answers without a new refresh token: keep the current one.
    this.refreshToken = RefreshToken ?? this.refreshToken;
    this.expiresAt = this.now() + Number(ExpiresIn ?? 3600) * 1000;
  }

  /** Forget the ID token (the API refused it): the next call signs in again. */
  invalidate() {
    this.idToken = null;
    this.expiresAt = 0;
  }

  /** A valid ID token, signing in or refreshing when needed. */
  async getIdToken() {
    if (this.idToken && this.now() < this.expiresAt - EXPIRY_MARGIN_MS) {
      return this.idToken;
    }
    // Concurrent callers share the same sign-in.
    this.pending ??= (async () => {
      try {
        if (this.refreshToken) {
          try {
            await this.refresh();
            return;
          } catch {
            // Refresh token expired (about 30 days) or revoked: sign in again.
            this.refreshToken = null;
          }
        }
        await this.login();
      } finally {
        this.pending = null;
      }
    })();
    await this.pending;
    return this.idToken;
  }
}
