import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { createTestContext, CSRF, bearer, PASSWORD } from '../helpers/context.js';

const ctx = await createTestContext('wassila_test_account');
const { api, models, sent, lastCode, newCredentials, registerAndVerify, login, loginAs, createAdmin } = ctx;
const { User, Order, Product, Notification } = models;

const AUTH = '/api/v1/auth';
const USERS = '/api/v1/users';
const NEW_PASSWORD = 'Another-Strong-Pass-77';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const refresh = (cookie) => api.post(`${AUTH}/refresh`).set(CSRF).set('Cookie', cookie);

before(() => ctx.start());
after(() => ctx.stop());

// ---------------------------------------------------------------- password reset

test('password reset: the new password works, the old password and old sessions are dead', async () => {
  const credentials = await registerAndVerify();
  const old = await loginAs(credentials);
  await sleep(1100); // tokens are timestamped in whole seconds

  const forgot = await api.post(`${AUTH}/password/forgot`).send({ phone: credentials.phone });
  assert.equal(forgot.status, 202);
  const reset = await api
    .post(`${AUTH}/password/reset`)
    .send({ phone: credentials.phone, code: lastCode(), newPassword: NEW_PASSWORD });
  assert.equal(reset.status, 200);

  assert.equal((await login(credentials)).status, 401, 'old password');
  assert.equal((await login({ ...credentials, password: NEW_PASSWORD })).status, 200, 'new password');
  assert.equal((await refresh(old.cookie)).status, 401, 'old refresh token');
  assert.equal((await api.get(`${AUTH}/me`).set(bearer(old.token))).status, 401, 'old access token');
});

test('password reset gives the same answer for unknown numbers and unverified accounts, and sends no SMS', async () => {
  const unverified = newCredentials();
  await api.post(`${AUTH}/register`).send(unverified);
  const smsBefore = sent.length;

  const known = await api.post(`${AUTH}/password/forgot`).send({ phone: unverified.phone });
  const unknown = await api.post(`${AUTH}/password/forgot`).send({ phone: '29999999' });
  assert.equal(known.status, 202);
  assert.deepEqual(known.body, unknown.body);
  assert.equal(sent.length, smsBefore);
});

test('a reset code only works for its own phone number, and only once', async () => {
  const victim = await registerAndVerify();
  const attacker = await registerAndVerify();
  await api.post(`${AUTH}/password/forgot`).send({ phone: attacker.phone });
  const attackerCode = lastCode();

  const cross = await api
    .post(`${AUTH}/password/reset`)
    .send({ phone: victim.phone, code: attackerCode, newPassword: NEW_PASSWORD });
  assert.equal(cross.status, 400);
  assert.equal((await login(victim)).status, 200, 'the victim is unaffected');

  const ok = await api
    .post(`${AUTH}/password/reset`)
    .send({ phone: attacker.phone, code: attackerCode, newPassword: NEW_PASSWORD });
  assert.equal(ok.status, 200);
  const again = await api
    .post(`${AUTH}/password/reset`)
    .send({ phone: attacker.phone, code: attackerCode, newPassword: 'Yet-Another-Pass-88' });
  assert.equal(again.status, 400);
});

// ---------------------------------------------------------------- password change and sessions

test('changing the password needs the current one, ends old sessions and keeps this device signed in', async () => {
  const credentials = await registerAndVerify();
  const session = await loginAs(credentials);
  const url = `${USERS}/me/password`;

  const wrong = await api
    .post(url)
    .set(bearer(session.token))
    .send({ currentPassword: 'Wrong-Password-123', newPassword: NEW_PASSWORD });
  assert.equal(wrong.status, 401);

  const ok = await api
    .post(url)
    .set(bearer(session.token))
    .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
  assert.equal(ok.status, 200);

  assert.equal((await refresh(session.cookie)).status, 401, 'old session is revoked');
  const newCookie = ok.headers['set-cookie'].find((c) => c.startsWith('wassila_rt=')).split(';')[0];
  assert.equal((await refresh(newCookie)).status, 200, 'this device stays signed in');
  assert.equal((await login({ ...credentials, password: NEW_PASSWORD })).status, 200);
});

test('logout everywhere ends all sessions', async () => {
  const credentials = await registerAndVerify();
  const a = await loginAs(credentials);
  const b = await loginAs(credentials);

  assert.equal((await api.post(`${AUTH}/logout-all`).set(bearer(a.token))).status, 204);
  assert.equal((await refresh(a.cookie)).status, 401);
  assert.equal((await refresh(b.cookie)).status, 401);
  assert.equal((await api.post(`${AUTH}/logout-all`)).status, 401);
});

// ---------------------------------------------------------------- profile

test('profile: editable fields change, protected fields are rejected, expert is not a role', async () => {
  const credentials = await registerAndVerify();
  const session = await loginAs(credentials);

  const ok = await api
    .patch(`${USERS}/me`)
    .set(bearer(session.token))
    .send({
      displayName: 'Salma B.',
      language: 'ar',
      expertProfile: { isExpert: true, specializations: ['olivier'], yearsOfExperience: 5 },
    });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.user.displayName, 'Salma B.');
  assert.equal(ok.body.data.user.expertProfile.isExpert, true);
  assert.equal(ok.body.data.user.role, 'member');

  const forbidden = [{ role: 'admin' }, { phone: '+21611111111' }, { username: 'hacker' }, { accountStatus: 'active' }, { isAdmin: true }, {}];
  for (const body of forbidden) {
    const res = await api.patch(`${USERS}/me`).set(bearer(session.token)).send(body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  assert.equal((await User.findOne({ username: credentials.username })).role, 'member');

  const denied = await api
    .patch(`${USERS}/me`)
    .set(bearer(session.token))
    .send({ transporterProfile: { vehicleType: 'truck' } });
  assert.equal(denied.status, 403, 'a member has no transporter profile');
  assert.equal((await api.patch(`${USERS}/me`).send({ bio: 'hi' })).status, 401);
});

test('a public profile never exposes private fields, and unknown or malformed ids are handled', async () => {
  const target = await registerAndVerify({ gender: 'female' });
  const viewer = await loginAs(await registerAndVerify());
  const targetUser = await User.findOne({ username: target.username });

  const res = await api.get(`${USERS}/${targetUser._id}`).set(bearer(viewer.token));
  assert.equal(res.status, 200);
  const text = JSON.stringify(res.body);
  for (const secret of [target.phone, 'phone', 'gender', 'passwordHash', 'accountStatus']) {
    assert.ok(!text.includes(secret), `leaked: ${secret}`);
  }

  assert.equal((await api.get(`${USERS}/${targetUser._id}`)).status, 401);
  assert.equal((await api.get(`${USERS}/not-an-id`).set(bearer(viewer.token))).status, 400);
  const unknown = await api.get(`${USERS}/${new mongoose.Types.ObjectId()}`).set(bearer(viewer.token));
  assert.equal(unknown.status, 404);
});

// ---------------------------------------------------------------- account deletion

test('account deletion needs the right password and confirmation, then anonymises the account', async () => {
  const credentials = await registerAndVerify();
  const session = await loginAs(credentials);
  const user = await User.findOne({ username: credentials.username });
  await Product.create({
    seller: user._id,
    title: 'Olives',
    category: 'olive-products',
    priceMillimes: 4500,
    unit: 'kg',
    quantityAvailable: 10,
    governorate: 'sfax',
  });
  await Notification.create({ user: user._id, type: 'order_updated' });

  const wrong = await api
    .delete(`${USERS}/me`)
    .set(bearer(session.token))
    .send({ password: 'Wrong-Password-123', confirmation: 'DELETE' });
  assert.equal(wrong.status, 401);
  const noConfirmation = await api.delete(`${USERS}/me`).set(bearer(session.token)).send({ password: PASSWORD });
  assert.equal(noConfirmation.status, 400);

  const res = await api
    .delete(`${USERS}/me`)
    .set(bearer(session.token))
    .send({ password: PASSWORD, confirmation: 'DELETE' });
  assert.equal(res.status, 204);

  const raw = await User.collection.findOne({ _id: user._id });
  assert.match(raw.username, /^del-[a-f0-9]{24}$/);
  assert.equal(raw.accountStatus, 'deleted');
  assert.equal(raw.phone, undefined);
  assert.equal(raw.passwordHash, undefined);
  assert.equal((await Product.findOne({ seller: user._id })).status, 'removed');
  assert.equal(await Notification.countDocuments({ user: user._id }), 0);

  assert.equal((await login(credentials)).status, 401);
  assert.equal((await api.get(`${AUTH}/me`).set(bearer(session.token))).status, 401);
  assert.equal((await refresh(session.cookie)).status, 401);
});

test('deletion is refused while there are active orders, and administrators cannot self-delete', async () => {
  const credentials = await registerAndVerify();
  const session = await loginAs(credentials);
  const user = await User.findOne({ username: credentials.username });

  const order = await Order.create({
    buyer: user._id,
    seller: new mongoose.Types.ObjectId(),
    product: new mongoose.Types.ObjectId(),
    productSnapshot: { title: 'Dates', unit: 'kg' },
    quantity: 5,
    unitPriceMillimes: 14000,
    status: 'pending',
  });
  const body = { password: PASSWORD, confirmation: 'DELETE' };

  const blocked = await api.delete(`${USERS}/me`).set(bearer(session.token)).send(body);
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.error.code, 'ACCOUNT_HAS_ACTIVE_ACTIVITY');

  await Order.updateOne({ _id: order._id }, { $set: { status: 'cancelled' } });
  assert.equal((await api.delete(`${USERS}/me`).set(bearer(session.token)).send(body)).status, 204);

  const admin = await createAdmin();
  const adminRes = await api.delete(`${USERS}/me`).set(bearer(admin.token)).send(body);
  assert.equal(adminRes.status, 403);
});