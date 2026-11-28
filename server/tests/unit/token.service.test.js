import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SignJWT } from 'jose';
import { env } from '../../src/config/env.js';
import {
  signAccessToken,
  verifyAccessToken,
  generateRefreshToken,
  hashToken,
} from '../../src/services/token.service.js';

const USER_ID = '507f1f77bcf86cd799439011';
const key = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
const now = () => Math.floor(Date.now() / 1000);

// Builds a token with correct claims, letting a test override one aspect.
// Pass sub: null to leave the subject out entirely.
function buildToken({
  secret = key,
  alg = 'HS256',
  issuer = env.JWT_ISSUER,
  audience = env.JWT_AUDIENCE,
  exp,
  sub = USER_ID,
} = {}) {
  const jwt = new SignJWT({})
    .setProtectedHeader({ alg })
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt(now() - 120)
    .setExpirationTime(exp ?? now() + 600)
    .setJti('test-jti');
  if (sub !== null) jwt.setSubject(sub);
  return jwt.sign(secret);
}

const rejectsWith = (code) => (err) => err.code === code;

test('a freshly signed token verifies and returns the user id', async () => {
  const token = await signAccessToken({ _id: USER_ID });
  const result = await verifyAccessToken(token);
  assert.equal(result.userId, USER_ID);
  assert.ok(result.jti);
});

test('the access token carries no role claim', async () => {
  const token = await signAccessToken({ _id: USER_ID, role: 'admin' });
  const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
  assert.equal(payload.role, undefined);
});

test('a token with a tampered payload is rejected', async () => {
  const token = await signAccessToken({ _id: USER_ID });
  const [header, payload, signature] = token.split('.');
  const forged = JSON.parse(Buffer.from(payload, 'base64url').toString());
  forged.sub = '507f1f77bcf86cd799439099';
  const forgedPayload = Buffer.from(JSON.stringify(forged)).toString('base64url');
  await assert.rejects(
    verifyAccessToken(`${header}.${forgedPayload}.${signature}`),
    rejectsWith('INVALID_TOKEN')
  );
});

test('a token signed with a different secret is rejected', async () => {
  const other = new TextEncoder().encode('x'.repeat(64));
  await assert.rejects(verifyAccessToken(await buildToken({ secret: other })), rejectsWith('INVALID_TOKEN'));
});

test('an expired token is reported as TOKEN_EXPIRED', async () => {
  await assert.rejects(verifyAccessToken(await buildToken({ exp: now() - 60 })), rejectsWith('TOKEN_EXPIRED'));
});

test('a token with the wrong audience is rejected', async () => {
  await assert.rejects(verifyAccessToken(await buildToken({ audience: 'someone-else' })), rejectsWith('INVALID_TOKEN'));
});

test('a token with the wrong issuer is rejected', async () => {
  await assert.rejects(verifyAccessToken(await buildToken({ issuer: 'evil-issuer' })), rejectsWith('INVALID_TOKEN'));
});

test('a token signed with another algorithm (HS512) is rejected', async () => {
  await assert.rejects(verifyAccessToken(await buildToken({ alg: 'HS512' })), rejectsWith('INVALID_TOKEN'));
});

test('an unsigned token ("alg: none") is rejected', async () => {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ sub: USER_ID, iss: env.JWT_ISSUER, aud: env.JWT_AUDIENCE, iat: now(), exp: now() + 600, jti: 'x' })
  ).toString('base64url');
  await assert.rejects(verifyAccessToken(`${header}.${payload}.`), rejectsWith('INVALID_TOKEN'));
});

test('a token without a subject is rejected', async () => {
  await assert.rejects(verifyAccessToken(await buildToken({ sub: null })), rejectsWith('INVALID_TOKEN'));
});

test('a token whose subject is not an ObjectId is rejected', async () => {
  await assert.rejects(verifyAccessToken(await buildToken({ sub: '{"$ne":null}' })), rejectsWith('INVALID_TOKEN'));
});

test('garbage input is rejected', async () => {
  await assert.rejects(verifyAccessToken('not-a-token'), rejectsWith('INVALID_TOKEN'));
  await assert.rejects(verifyAccessToken(''), rejectsWith('INVALID_TOKEN'));
});

test('refresh tokens are random, long, and stored only as a SHA-256 hash', () => {
  const a = generateRefreshToken();
  const b = generateRefreshToken();
  assert.notEqual(a.token, b.token);
  assert.ok(a.token.length >= 43);
  assert.equal(a.tokenHash, hashToken(a.token));
  assert.match(a.tokenHash, /^[a-f0-9]{64}$/);
  assert.notEqual(a.tokenHash, a.token);
});