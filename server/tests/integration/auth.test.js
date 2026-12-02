import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import supertest from 'supertest';

// This test file uses its OWN database and turns rate limits off (they are tested separately).
const TEST_DB = 'wassila_test_auth';
process.env.MONGODB_URI = process.env.MONGODB_URI.replace(/\/wassila(\?|$)/, `/${TEST_DB}$1`);
process.env.RATE_LIMITS_ENABLED = 'false';
process.env.LOG_LEVEL = 'silent';

const { connectDatabase, disconnectDatabase } = await import('../../src/config/database.js');
const { default: app } = await import('../../src/app.js');
const { consoleProvider } = await import('../../src/services/sms/console.provider.js');
const models = await import('../../src/models/index.js');
const { User, RefreshToken, AuditLog } = models;

const api = supertest(app);
const AUTH = '/api/v1/auth';
const PASSWORD = 'Correct-Horse-Battery-9';
const CSRF = { 'X-Requested-With': 'wassila-web' };

// Intercept SMS: capture the text instead of sending anything.
const sent = [];
mock.method(consoleProvider, 'send', async ({ to, text }) => {
  sent.push({ to, text });
  return { status: 'sent' };
});
const lastCode = () => sent.at(-1).text.match(/\d{6}/)[0];

let counter = 0;
function newCredentials(overrides = {}) {
  counter += 1;
  const n = String(counter).padStart(2, '0');
  return {
    username: `user${n}.test`,
    password: PASSWORD,
    phone: `200000${n}`, // 8 digits: treated as a Tunisian number
    governorate: 'sfax',
    role: 'member',
    acceptTerms: true,
    ...overrides,
  };
}

async function registerAndVerify(overrides) {
  const credentials = newCredentials(overrides);
  const registered = await api.post(`${AUTH}/register`).send(credentials);
  assert.equal(registered.status, 201);
  const verified = await api
    .post(`${AUTH}/phone/verify`)
    .send({ phone: credentials.phone, code: lastCode() });
  assert.equal(verified.status, 200);
  return credentials;
}

const login = (credentials) =>
  api.post(`${AUTH}/login`).send({ username: credentials.username, password: credentials.password });
const refreshCookieOf = (res) => res.headers['set-cookie']?.find((c) => c.startsWith('wassila_rt='));
const cookieValue = (setCookie) => setCookie.split(';')[0];
const refresh = (cookie) => api.post(`${AUTH}/refresh`).set(CSRF).set('Cookie', cookie);

before(async () => {
  await connectDatabase();
  assert.equal(mongoose.connection.name, TEST_DB, 'tests must use their own test database');
  // Wait for unique indexes to exist before testing duplicates.
  await Promise.all(Object.values(models).map((model) => model.init()));
});

after(async () => {
  mock.restoreAll();
  if (mongoose.connection.name === TEST_DB) {
    await mongoose.connection.dropDatabase();
  }
  await disconnectDatabase();
});

// ---------------------------------------------------------------- registration

test('registration creates an unverified account and returns no secrets or tokens', async () => {
  const credentials = newCredentials();
  const res = await api.post(`${AUTH}/register`).send(credentials);

  assert.equal(res.status, 201);
  assert.equal(res.body.data.user.username, credentials.username);
  assert.equal(res.body.data.verification.otpSent, true);
  const text = JSON.stringify(res.body);
  assert.ok(!text.includes('passwordHash'));
  assert.ok(!text.includes(credentials.password));
  assert.equal(res.body.data.accessToken, undefined);
  assert.equal(res.headers['set-cookie'], undefined);
});

test('the password is stored as a bcrypt hash, never in clear', async () => {
  const credentials = newCredentials();
  await api.post(`${AUTH}/register`).send(credentials);
  const user = await User.findOne({ username: credentials.username }).select('+passwordHash +phone');
  assert.match(user.passwordHash, /^\$2[aby]\$12\$/);
  assert.notEqual(user.passwordHash, credentials.password);
  assert.equal(user.phone, `+216${credentials.phone}`);
  assert.equal(user.verification.phoneVerified, false);
});

test('registration rejects bad, malicious or privilege-escalating input', async () => {
  const bad = [
    ['short password', { password: 'short1' }],
    ['password containing the username', { username: 'alice.test', password: 'alice.test-123456' }],
    ['unknown field (isAdmin)', { isAdmin: true }],
    ['admin role', { role: 'admin' }],
    ['NoSQL operator as username', { username: { $ne: null } }],
    ['NoSQL operator as phone', { phone: { $gt: '' } }],
    ['terms not accepted', { acceptTerms: false }],
    ['invalid governorate', { governorate: 'atlantis' }],
    ['invalid phone number', { phone: '123' }],
    ['common password', { password: 'password1234' }],
  ];
  for (const [label, overrides] of bad) {
    const res = await api.post(`${AUTH}/register`).send(newCredentials(overrides));
    assert.equal(res.status, 400, label);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR', label);
  }
});

test('a taken username is reported', async () => {
  const first = newCredentials();
  await api.post(`${AUTH}/register`).send(first);
  const second = await api.post(`${AUTH}/register`).send(newCredentials({ username: first.username }));
  assert.equal(second.status, 409);
  assert.equal(second.body.error.code, 'USERNAME_TAKEN');
});

test('an unverified account is replaced when someone else registers the same phone number', async () => {
  const squatter = newCredentials();
  await api.post(`${AUTH}/register`).send(squatter);
  const owner = newCredentials({ phone: squatter.phone });
  const res = await api.post(`${AUTH}/register`).send(owner);

  assert.equal(res.status, 201);
  assert.equal(await User.exists({ username: squatter.username }), null);
  assert.ok(await User.exists({ username: owner.username }));
});

test('a phone number of a VERIFIED account cannot be registered again', async () => {
  const verified = await registerAndVerify();
  const res = await api.post(`${AUTH}/register`).send(newCredentials({ phone: verified.phone }));
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'REGISTRATION_FAILED');
});

// ---------------------------------------------------------------- phone verification

test('login is refused until the phone number is verified', async () => {
  const credentials = newCredentials();
  await api.post(`${AUTH}/register`).send(credentials);
  const res = await login(credentials);
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'PHONE_NOT_VERIFIED');
});

test('a wrong verification code is rejected, the right one works', async () => {
  const credentials = newCredentials();
  await api.post(`${AUTH}/register`).send(credentials);
  const code = lastCode();

  const wrong = await api
    .post(`${AUTH}/phone/verify`)
    .send({ phone: credentials.phone, code: code === '000000' ? '111111' : '000000' });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.error.code, 'OTP_INVALID');

  const right = await api.post(`${AUTH}/phone/verify`).send({ phone: credentials.phone, code });
  assert.equal(right.status, 200);
  assert.equal(right.body.data.verified, true);
});

test('resending a code answers the same way for known and unknown numbers', async () => {
  const credentials = newCredentials();
  await api.post(`${AUTH}/register`).send(credentials);
  const known = await api.post(`${AUTH}/phone/resend`).send({ phone: credentials.phone });
  const unknown = await api.post(`${AUTH}/phone/resend`).send({ phone: '29999999' });
  assert.equal(known.status, 202);
  assert.equal(unknown.status, 202);
  assert.deepEqual(known.body, unknown.body);
});

// ---------------------------------------------------------------- login

test('login failures look identical for an unknown user and a wrong password', async () => {
  const credentials = await registerAndVerify();
  const wrongPassword = await api
    .post(`${AUTH}/login`)
    .send({ username: credentials.username, password: 'Wrong-Password-123' });
  const unknownUser = await api
    .post(`${AUTH}/login`)
    .send({ username: 'nobody.here', password: 'Wrong-Password-123' });

  assert.equal(wrongPassword.status, 401);
  assert.equal(unknownUser.status, 401);
  assert.deepEqual(wrongPassword.body, unknownUser.body);
});

test('login rejects NoSQL operators in the credentials', async () => {
  const res = await api.post(`${AUTH}/login`).send({ username: { $ne: null }, password: { $ne: null } });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'VALIDATION_ERROR');
});

test('a successful login returns an access token and a protected refresh cookie', async () => {
  const credentials = await registerAndVerify();
  const res = await login(credentials);

  assert.equal(res.status, 200);
  assert.equal(res.body.data.tokenType, 'Bearer');
  assert.equal(res.body.data.accessToken.split('.').length, 3);
  assert.equal(res.body.data.user.username, credentials.username);
  assert.equal(res.body.data.user.phone, undefined);
  assert.ok(!JSON.stringify(res.body).includes('passwordHash'));

  const cookie = refreshCookieOf(res);
  assert.ok(cookie, 'refresh cookie is set');
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Strict/i);
  assert.match(cookie, /Path=\/api\/v1\/auth/i);
  assert.ok(!cookie.includes(res.body.data.accessToken));
});

test('the account is locked after 5 failed attempts, even for the correct password', async () => {
  const credentials = await registerAndVerify();
  for (let i = 0; i < 5; i += 1) {
    const res = await api
      .post(`${AUTH}/login`)
      .send({ username: credentials.username, password: 'Wrong-Password-123' });
    assert.equal(res.status, 401);
  }
  const locked = await login(credentials);
  assert.equal(locked.status, 429);
  assert.equal(locked.body.error.code, 'ACCOUNT_LOCKED');
});

test('a suspended account cannot log in and its existing token stops working', async () => {
  const credentials = await registerAndVerify();
  const session = await login(credentials);
  const token = session.body.data.accessToken;

  await User.updateOne({ username: credentials.username }, { $set: { accountStatus: 'suspended' } });

  const relogin = await login(credentials);
  assert.equal(relogin.status, 403);
  assert.equal(relogin.body.error.code, 'ACCOUNT_SUSPENDED');

  const me = await api.get(`${AUTH}/me`).set('Authorization', `Bearer ${token}`);
  assert.equal(me.status, 403);
});

// ---------------------------------------------------------------- me / middleware

test('GET /me returns the profile (with phone) only for an authenticated user', async () => {
  const credentials = await registerAndVerify();
  const session = await login(credentials);

  const me = await api.get(`${AUTH}/me`).set('Authorization', `Bearer ${session.body.data.accessToken}`);
  assert.equal(me.status, 200);
  assert.equal(me.body.data.user.username, credentials.username);
  assert.equal(me.body.data.user.phone, `+216${credentials.phone}`);
  assert.equal(me.body.data.user.role, 'member');

  const anonymous = await api.get(`${AUTH}/me`);
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.body.error.code, 'UNAUTHENTICATED');

  const garbage = await api.get(`${AUTH}/me`).set('Authorization', 'Bearer not.a.token');
  assert.equal(garbage.status, 401);
  assert.equal(garbage.body.error.code, 'INVALID_TOKEN');
});

test('a refresh token cannot be used as an access token', async () => {
  const credentials = await registerAndVerify();
  const session = await login(credentials);
  const refreshValue = cookieValue(refreshCookieOf(session)).split('=')[1];

  const res = await api.get(`${AUTH}/me`).set('Authorization', `Bearer ${refreshValue}`);
  assert.equal(res.status, 401);
});

// ---------------------------------------------------------------- refresh and logout

test('refresh requires the CSRF header and an allowed origin', async () => {
  const credentials = await registerAndVerify();
  const cookie = cookieValue(refreshCookieOf(await login(credentials)));

  const noHeader = await api.post(`${AUTH}/refresh`).set('Cookie', cookie);
  assert.equal(noHeader.status, 403);
  assert.equal(noHeader.body.error.code, 'CSRF_REJECTED');

  const badOrigin = await api
    .post(`${AUTH}/refresh`)
    .set(CSRF)
    .set('Origin', 'https://evil.example')
    .set('Cookie', cookie);
  assert.equal(badOrigin.status, 403);

  const noCookie = await api.post(`${AUTH}/refresh`).set(CSRF);
  assert.equal(noCookie.status, 401);
  assert.equal(noCookie.body.error.code, 'INVALID_REFRESH');
});

test('refresh rotates the token and detects reuse of a stolen one', async () => {
  const credentials = await registerAndVerify();
  const cookieA = cookieValue(refreshCookieOf(await login(credentials)));

  // 1. Normal rotation: A -> B
  const first = await refresh(cookieA);
  assert.equal(first.status, 200);
  assert.ok(first.body.data.accessToken);
  const cookieB = cookieValue(refreshCookieOf(first));
  assert.notEqual(cookieB, cookieA);

  // 2. A used again immediately: treated as a harmless race, B still works
  const race = await refresh(cookieA);
  assert.equal(race.status, 401);
  assert.equal(race.body.error.code, 'INVALID_REFRESH');
  const second = await refresh(cookieB);
  assert.equal(second.status, 200);
  const cookieC = cookieValue(refreshCookieOf(second));

  // 3. Time passes, then the old token A is replayed: theft. The whole session is revoked.
  await RefreshToken.collection.updateMany(
    { revokedReason: 'rotated' },
    { $set: { revokedAt: new Date(Date.now() - 60 * 1000) } }
  );
  const reuse = await refresh(cookieA);
  assert.equal(reuse.status, 401);
  assert.equal(reuse.body.error.code, 'REFRESH_REUSE');

  // 4. Even the latest legitimate token is now dead
  const dead = await refresh(cookieC);
  assert.equal(dead.status, 401);

  const entry = await AuditLog.findOne({ action: 'auth.refresh_reuse' });
  assert.ok(entry, 'reuse was written to the audit log');
});

test('logout ends the session and clears the cookie', async () => {
  const credentials = await registerAndVerify();
  const cookie = cookieValue(refreshCookieOf(await login(credentials)));

  const withoutHeader = await api.post(`${AUTH}/logout`).set('Cookie', cookie);
  assert.equal(withoutHeader.status, 403);

  const res = await api.post(`${AUTH}/logout`).set(CSRF).set('Cookie', cookie);
  assert.equal(res.status, 204);
  assert.match(res.headers['set-cookie'].join(';'), /wassila_rt=;/);

  const after = await refresh(cookie);
  assert.equal(after.status, 401);
});

// ---------------------------------------------------------------- audit

test('security events are audited, and no secrets end up in the audit log', async () => {
  const logins = await AuditLog.countDocuments({ action: 'auth.login' });
  assert.ok(logins > 0);
  assert.ok(await AuditLog.exists({ action: 'auth.login', outcome: 'failure' }));
  assert.ok(await AuditLog.exists({ action: 'auth.account_lock' }));

  const everything = JSON.stringify(await AuditLog.find().lean());
  assert.ok(!everything.includes(PASSWORD));
  assert.ok(!everything.includes('passwordHash'));
});