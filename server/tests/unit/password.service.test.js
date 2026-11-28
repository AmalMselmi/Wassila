import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPassword,
  verifyPassword,
  verifyPasswordOrDummy,
} from '../../src/services/password.service.js';

const PASSWORD = 'Correct-Horse-Battery-9';

test('hashPassword produces a bcrypt hash with cost 12, never the password', async () => {
  const hash = await hashPassword(PASSWORD);
  assert.match(hash, /^\$2[aby]\$12\$/);
  assert.ok(!hash.includes(PASSWORD));
});

test('the same password hashes differently each time (random salt)', async () => {
  const [a, b] = await Promise.all([hashPassword(PASSWORD), hashPassword(PASSWORD)]);
  assert.notEqual(a, b);
});

test('verifyPassword accepts the right password and rejects a wrong one', async () => {
  const hash = await hashPassword(PASSWORD);
  assert.equal(await verifyPassword(PASSWORD, hash), true);
  assert.equal(await verifyPassword('wrong-password-123', hash), false);
});

test('verifyPasswordOrDummy returns false for an unknown user (no hash)', async () => {
  assert.equal(await verifyPasswordOrDummy(PASSWORD, undefined), false);
});

test('verifyPasswordOrDummy still verifies a real hash', async () => {
  const hash = await hashPassword(PASSWORD);
  assert.equal(await verifyPasswordOrDummy(PASSWORD, hash), true);
  assert.equal(await verifyPasswordOrDummy('nope-nope-nope', hash), false);
});