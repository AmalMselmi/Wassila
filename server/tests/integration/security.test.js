import { test } from 'node:test';
import assert from 'node:assert/strict';
import supertest from 'supertest';

// Rate limits must be ON for this file (other test files turn them off).
process.env.RATE_LIMITS_ENABLED = 'true';
process.env.LOG_LEVEL = 'silent';

const { default: app } = await import('../../src/app.js');
const { env } = await import('../../src/config/env.js');
const { errorHandler } = await import('../../src/middleware/errorHandler.js');
const { AppError } = await import('../../src/utils/AppError.js');

const api = supertest(app);

// A minimal stand-in for an Express response, to call the error handler directly.
function fakeRes() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}
const quietReq = { log: { error() {}, warn() {} } };

test('security headers are set and the framework is not advertised', async () => {
  const res = await api.get('/api/v1/health');
  assert.equal(res.status, 200);
  assert.equal(res.headers['x-powered-by'], undefined);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.ok(res.headers['x-frame-options']);
  assert.ok(res.headers['content-security-policy']);
  assert.ok(res.headers['strict-transport-security']);
});

test('CORS: an allowed origin gets CORS headers, an unknown origin does not', async () => {
  const allowed = await api.get('/api/v1/health').set('Origin', env.CORS_ORIGINS[0]);
  assert.equal(allowed.headers['access-control-allow-origin'], env.CORS_ORIGINS[0]);
  assert.equal(allowed.headers['access-control-allow-credentials'], 'true');

  const unknown = await api.get('/api/v1/health').set('Origin', 'https://evil.example');
  assert.equal(unknown.headers['access-control-allow-origin'], undefined);
});

test('authentication responses are never cached', async () => {
  const res = await api.get('/api/v1/auth/me');
  assert.equal(res.status, 401);
  assert.equal(res.headers['cache-control'], 'no-store');
});

test('unknown routes and malformed JSON return clean JSON errors without a stack trace', async () => {
  const notFound = await api.get('/api/v1/does-not-exist');
  assert.equal(notFound.status, 404);
  assert.equal(notFound.body.success, false);
  assert.equal(notFound.body.error.code, 'NOT_FOUND');
  assert.equal(notFound.body.error.stack, undefined);

  const malformed = await api
    .post('/api/v1/auth/login')
    .set('Content-Type', 'application/json')
    .send('{bad json');
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body.error.code, 'INVALID_JSON');
  assert.equal(malformed.body.error.stack, undefined);
});

test('oversized request bodies are refused', async () => {
  const res = await api
    .post('/api/v1/auth/login')
    .set('Content-Type', 'application/json')
    .send(JSON.stringify({ data: 'x'.repeat(200 * 1024) }));
  assert.equal(res.status, 413);
  assert.equal(res.body.error.code, 'PAYLOAD_TOO_LARGE');
});

test('an unexpected error never leaks its internal message to the client', () => {
  const res = fakeRes();
  errorHandler(new Error('connection string mongodb://admin:hunter2@db'), quietReq, res, () => {});

  assert.equal(res.statusCode, 500);
  assert.equal(res.body.success, false);
  assert.equal(res.body.error.code, 'INTERNAL_ERROR');
  assert.equal(res.body.error.message, 'Something went wrong');
});

test('known errors never include a stack trace', () => {
  const res = fakeRes();
  errorHandler(new AppError(403, 'FORBIDDEN', 'Nope'), quietReq, res, () => {});

  assert.equal(res.statusCode, 403);
  assert.equal(res.body.error.code, 'FORBIDDEN');
  assert.equal(res.body.error.stack, undefined);
});

// Keep this test last: it uses up the login rate limit for this process.
test('login is rate limited per IP address', async () => {
  // An empty body is rejected by validation (400) before any database access,
  // but every request still counts toward the limit.
  for (let i = 0; i < 20; i += 1) {
    const res = await api.post('/api/v1/auth/login').send({});
    assert.equal(res.status, 400, `request ${i + 1} should reach validation`);
  }
  const blocked = await api.post('/api/v1/auth/login').send({});
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.error.code, 'RATE_LIMITED');
});