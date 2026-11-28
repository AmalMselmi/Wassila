import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { BCRYPT_COST } from '../config/security.js';

export function hashPassword(password) {
  return bcrypt.hash(password, BCRYPT_COST);
}

export function verifyPassword(password, hash) {
  return bcrypt.compare(password, hash);
}

let dummyHashPromise;

/**
 * Compares a password against a stored hash. If there is no hash (unknown user),
 * it still performs a bcrypt comparison against a dummy hash and returns false,
 * so response time does not reveal whether the account exists.
 */
export async function verifyPasswordOrDummy(password, hash) {
  if (hash) {
    return bcrypt.compare(password, hash);
  }
  dummyHashPromise ??= bcrypt.hash(crypto.randomUUID(), BCRYPT_COST);
  await bcrypt.compare(password, await dummyHashPromise);
  return false;
}