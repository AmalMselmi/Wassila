import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { SignJWT } from 'jose';
import { createTestContext, bearer } from '../helpers/context.js';

const ctx = await createTestContext('wassila_test_rbac');
const { api, models, registerAndVerify, loginAs, createAdmin } = ctx;
const { env } = await import('../../src/config/env.js');

const ADMIN_URL = '/api/v1/admin/audit-logs';

before(() => ctx.start());
after(() => ctx.stop());

test('an anonymous request to an admin endpoint is rejected', async () => {
  const res = await api.get(ADMIN_URL);
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'UNAUTHENTICATED');
});

test('members and transporters cannot use admin endpoints', async () => {
  const member = await loginAs(await registerAndVerify());
  const transporter = await loginAs(await registerAndVerify({ role: 'transporter' }));

  for (const session of [member, transporter]) {
    const res = await api.get(ADMIN_URL).set(bearer(session.token));
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
  }
});

test('client-controlled hints cannot grant admin access', async () => {
  const member = await loginAs(await registerAndVerify());
  const res = await api
    .get(ADMIN_URL)
    .set(bearer(member.token))
    .set('X-User-Role', 'admin')
    .set('X-Role', 'admin')
    .query({});
  assert.equal(res.status, 403);
});

test('an administrator can read the audit log, and earlier denials were recorded', async () => {
  const admin = await createAdmin();
  const res = await api.get(ADMIN_URL).set(bearer(admin.token));

  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.body.data.items));
  assert.ok(res.body.data.pagination.total > 0);

  const denied = await api.get(`${ADMIN_URL}?action=access.denied`).set(bearer(admin.token));
  assert.equal(denied.status, 200);
  assert.ok(denied.body.data.items.length >= 2, 'denied attempts are audited');
  assert.ok(denied.body.data.items.every((entry) => entry.outcome === 'denied'));

  const text = JSON.stringify(res.body);
  assert.ok(!text.includes('passwordHash'));
  assert.ok(!text.includes('wassila_rt'));
});

test('audit-log queries are validated (limits, unknown parameters, operator injection)', async () => {
  const admin = await createAdmin();
  const bad = [
    '?limit=1000',
    '?page=0',
    '?outcome=maybe',
    '?unknown=1',
    '?action[$ne]=x',
    '?action=NOT%20VALID',
  ];
  for (const query of bad) {
    const res = await api.get(`${ADMIN_URL}${query}`).set(bearer(admin.token));
    assert.equal(res.status, 400, query);
  }
});

test('a token forged for an administrator, signed with the wrong key, is rejected', async () => {
  const admin = await createAdmin();
  const forged = await new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(admin.user._id))
    .setIssuer(env.JWT_ISSUER)
    .setAudience(env.JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime('10m')
    .setJti('forged')
    .sign(new TextEncoder().encode('y'.repeat(64)));

  const res = await api.get(ADMIN_URL).set(bearer(forged));
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'INVALID_TOKEN');
});

test('a suspended administrator loses access immediately', async () => {
  const admin = await createAdmin();
  assert.equal((await api.get(ADMIN_URL).set(bearer(admin.token))).status, 200);

  await models.User.updateOne({ _id: admin.user._id }, { $set: { accountStatus: 'suspended' } });
  const res = await api.get(ADMIN_URL).set(bearer(admin.token));
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'ACCOUNT_SUSPENDED');
});

test('demoting an administrator takes effect on the very next request', async () => {
  const admin = await createAdmin();
  await models.User.updateOne({ _id: admin.user._id }, { $set: { role: 'member' } });
  const res = await api.get(ADMIN_URL).set(bearer(admin.token));
  assert.equal(res.status, 403);
});