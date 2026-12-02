import { mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import supertest from 'supertest';

export const PASSWORD = 'Correct-Horse-Battery-9';
export const CSRF = { 'X-Requested-With': 'wassila-web' };
export const bearer = (token) => ({ Authorization: `Bearer ${token}` });

/**
 * Creates an isolated test context. Each test file must pass its OWN database name,
 * because node runs test files in parallel.
 */
export async function createTestContext(dbName) {
  process.env.MONGODB_URI = process.env.MONGODB_URI.replace(/\/wassila(\?|$)/, `/${dbName}$1`);
  process.env.RATE_LIMITS_ENABLED = 'false';
  process.env.LOG_LEVEL = 'silent';

  const { connectDatabase, disconnectDatabase } = await import('../../src/config/database.js');
  const { default: app } = await import('../../src/app.js');
  const { consoleProvider } = await import('../../src/services/sms/console.provider.js');
  const { hashPassword } = await import('../../src/services/password.service.js');
  const models = await import('../../src/models/index.js');

  const api = supertest(app);
  const AUTH = '/api/v1/auth';

  // Intercept SMS: capture the text instead of sending anything.
  const sent = [];
  mock.method(consoleProvider, 'send', async ({ to, text }) => {
    sent.push({ to, text });
    return { status: 'sent' };
  });
  const lastCode = () => sent.at(-1).text.match(/\d{6}/)[0];

  let counter = 0;
  const nextNumber = () => {
    counter += 1;
    return counter;
  };

  function newCredentials(overrides = {}) {
    const n = String(nextNumber()).padStart(2, '0');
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
    assert.equal(registered.status, 201, 'registration failed');
    const verified = await api
      .post(`${AUTH}/phone/verify`)
      .send({ phone: credentials.phone, code: lastCode() });
    assert.equal(verified.status, 200, 'phone verification failed');
    return credentials;
  }

  const login = (credentials) =>
    api.post(`${AUTH}/login`).send({ username: credentials.username, password: credentials.password });

  async function loginAs(credentials) {
    const res = await login(credentials);
    assert.equal(res.status, 200, 'login failed');
    const setCookie = res.headers['set-cookie'].find((cookie) => cookie.startsWith('wassila_rt='));
    return { token: res.body.data.accessToken, cookie: setCookie.split(';')[0], user: res.body.data.user };
  }

  // Administrators cannot be created through the API, so tests create them directly.
  async function createAdmin() {
    const n = nextNumber();
    const user = await models.User.create({
      username: `admin${n}.test`,
      passwordHash: await hashPassword(PASSWORD),
      phone: `+21699${String(n).padStart(6, '0')}`,
      role: 'admin',
      governorate: 'tunis',
      consent: { acceptedAt: new Date() },
      verification: { phoneVerified: true },
    });
    const session = await loginAs({ username: user.username, password: PASSWORD });
    return { ...session, user };
  }

  async function start() {
    await connectDatabase();
    assert.equal(mongoose.connection.name, dbName, 'tests must use their own test database');
    await Promise.all(Object.values(models).map((model) => model.init()));
  }

  async function stop() {
    mock.restoreAll();
    if (mongoose.connection.name === dbName) {
      await mongoose.connection.dropDatabase();
    }
    await disconnectDatabase();
  }

  return {
    api,
    models,
    sent,
    lastCode,
    newCredentials,
    registerAndVerify,
    login,
    loginAs,
    createAdmin,
    start,
    stop,
  };
}