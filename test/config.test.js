import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig, DEFAULT_CONFIG, hasCredentials } from '../src/config.js';

test('normalizeConfig returns the defaults when called with no argument', () => {
  assert.deepEqual(normalizeConfig(), DEFAULT_CONFIG);
});

test('normalizeConfig keeps user values and trims the e-mail', () => {
  const config = normalizeConfig({ email: ' me@example.com ', password: ' p4ss ' });
  assert.equal(config.email, 'me@example.com');
  assert.equal(config.password, ' p4ss ', 'a password is never trimmed');
});

test('normalizeConfig coerces the refresh interval and keeps it in bounds', () => {
  assert.equal(normalizeConfig({ poll_frequency: '600' }).poll_frequency, 600);
  assert.equal(normalizeConfig({ poll_frequency: 5 }).poll_frequency, 60);
  assert.equal(normalizeConfig({ poll_frequency: 99999 }).poll_frequency, 3600);
  assert.equal(
    normalizeConfig({ poll_frequency: 'abc' }).poll_frequency,
    DEFAULT_CONFIG.poll_frequency,
  );
});

test('hasCredentials needs both the e-mail and the password', () => {
  assert.equal(hasCredentials(normalizeConfig()), false);
  assert.equal(hasCredentials(normalizeConfig({ email: 'me@example.com' })), false);
  assert.equal(hasCredentials(normalizeConfig({ email: 'me@example.com', password: 'x' })), true);
});
