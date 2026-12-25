import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createTestContext, bearer } from '../helpers/context.js';

const ctx = await createTestContext('wassila_test_batches');
const { api, models, registerAndVerify, loginAs, createAdmin } = ctx;
const { AgriculturalBatch, TraceabilityEvent, User } = models;

const URL = '/api/v1/batches';
const dayOffset = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

let producer;
let other;
let admin;

before(async () => {
  await ctx.start();
  producer = await loginAs(await registerAndVerify());
  other = await loginAs(await registerAndVerify());
  admin = await createAdmin();
});
after(() => ctx.stop());

// ---------------------------------------------------------------- helpers

const batchBody = (overrides = {}) => ({
  productName: 'Olives Chemlali',
  category: 'olive-products',
  origin: { governorate: 'sfax', locality: 'Sfax' },
  harvestDate: dayOffset(-10),
  quantity: { amount: 800, unit: 'kg' },
  production: { method: 'traditional', practices: 'Récolte manuelle' },
  ...overrides,
});

async function create(session = producer, overrides) {
  const res = await api.post(URL).set(bearer(session.token)).send(batchBody(overrides));
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data.batch;
}

const patch = (session, batch, body) => api.patch(`${URL}/${batch.id}`).set(bearer(session.token)).send(body);
const addEvent = (session, batch, body) =>
  api.post(`${URL}/${batch.id}/events`).set(bearer(session.token)).send(body);
const publicPage = (code) => api.get(`${URL}/public/${code}`);

// ---------------------------------------------------------------- creating

test('a producer creates a batch: random code, automatic first step, producer from the login', async () => {
  const batch = await create();

  assert.match(batch.code, /^[A-HJ-NP-Z2-9]{10}$/);
  assert.equal(batch.status, 'active');
  assert.equal(batch.revision, 0);
  assert.deepEqual(
    batch.events.map((event) => event.type),
    ['batch_created']
  );
  assert.equal(batch.events[0].source, 'system');

  const stored = await AgriculturalBatch.findById(batch.id);
  assert.equal(String(stored.producer), producer.user.id);

  const second = await create();
  assert.notEqual(second.code, batch.code);
});

test('invalid or malicious input is rejected, and "organic" is only ever a claim', async () => {
  const bad = [
    ['code injected', { code: 'AAAAAAAAAA' }],
    ['producer injected', { producer: other.user.id }],
    ['revision injected', { revision: 5 }],
    ['status injected', { status: 'archived' }],
    ['unknown field', { isCertified: true }],
    ['certified value', { production: { method: 'certified_organic' } }],
    ['future harvest date', { harvestDate: dayOffset(5) }],
    ['not a date', { harvestDate: 'yesterday' }],
    ['negative quantity', { quantity: { amount: -1, unit: 'kg' } }],
    ['unknown category', { category: 'weapons' }],
    ['unknown region', { origin: { governorate: 'atlantis' } }],
    ['operator as name', { productName: { $ne: null } }],
  ];
  for (const [label, overrides] of bad) {
    const res = await api.post(URL).set(bearer(producer.token)).send(batchBody(overrides));
    assert.equal(res.status, 400, label);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR', label);
  }
});

test('only signed-in members and transporters manage batches', async () => {
  assert.equal((await api.post(URL).send(batchBody())).status, 401);
  assert.equal((await api.get(URL)).status, 401);
  assert.equal((await api.post(URL).set(bearer(admin.token)).send(batchBody())).status, 403);
  assert.equal((await api.get(URL).set(bearer(admin.token))).status, 403);
});

// ---------------------------------------------------------------- the public page

test('anyone can open the public page, and it shows only what was declared', async () => {
  const creds = await registerAndVerify({ gender: 'female' });
  const owner = await loginAs(creds);
  const batch = await create(owner);
  await addEvent(owner, batch, { type: 'storage', description: 'Caisses ventilées' });

  const res = await publicPage(batch.code);
  assert.equal(res.status, 200);
  const trace = res.body.data.trace;
  assert.equal(trace.productName, 'Olives Chemlali');
  assert.equal(trace.production.method, 'traditional');
  assert.deepEqual(
    trace.events.map((event) => event.type),
    ['batch_created', 'storage']
  );
  assert.equal(trace.producer.username, owner.user.username);

  const text = JSON.stringify(res.body);
  for (const secret of [creds.phone, '+216', 'gender', 'passwordHash', 'accountStatus', batch.id, owner.user.id]) {
    assert.ok(!text.includes(secret), `leaked: ${secret}`);
  }

  assert.equal((await publicPage(batch.code.toLowerCase())).status, 200, 'the code is case-insensitive');
});

test('unknown or malformed codes are handled, and a suspended producer’s batches disappear', async () => {
  assert.equal((await publicPage('AAAAAAAAAA')).status, 404);
  for (const code of ['abc', '0OIL1AAAAA', 'AAAAAAAAAAA', '..%2F..%2Fx']) {
    assert.equal((await publicPage(code)).status, 400, code);
  }

  const owner = await loginAs(await registerAndVerify());
  const batch = await create(owner);
  assert.equal((await publicPage(batch.code)).status, 200);

  await User.updateOne({ _id: owner.user.id }, { $set: { accountStatus: 'suspended' } });
  assert.equal((await publicPage(batch.code)).status, 404);
});

// ---------------------------------------------------------------- ownership

test('other users cannot see or change someone else’s batch, and it stays unchanged', async () => {
  const batch = await create();

  for (const session of [other, admin]) {
    const expected = session === admin ? 403 : 404;
    assert.equal((await api.get(`${URL}/${batch.id}`).set(bearer(session.token))).status, expected);
    assert.equal((await patch(session, batch, { productName: 'Hacked' })).status, expected);
    assert.equal((await addEvent(session, batch, { type: 'note', description: 'Hacked' })).status, expected);
  }
  assert.equal((await api.get(`${URL}/${batch.id}`)).status, 401);
  assert.equal((await api.get(`${URL}/not-an-id`).set(bearer(producer.token))).status, 400);

  const stored = await AgriculturalBatch.findById(batch.id);
  assert.equal(stored.productName, 'Olives Chemlali');
  assert.equal(await TraceabilityEvent.countDocuments({ batch: batch.id }), 1);

  const mine = await api.get(URL).set(bearer(other.token));
  assert.ok(!mine.body.data.items.some((entry) => entry.id === batch.id));
});

// ---------------------------------------------------------------- the visible edit trail

test('every edit is recorded as a history step that names the fields, not their values', async () => {
  const batch = await create();

  const res = await patch(producer, batch, { quantity: { amount: 750 }, origin: { locality: 'Mahrès' } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const updated = res.body.data.batch;
  assert.equal(updated.revision, 1);
  assert.equal(updated.quantity.amount, 750);
  assert.equal(updated.quantity.unit, 'kg');

  const last = updated.events.at(-1);
  assert.equal(last.type, 'batch_edited');
  assert.deepEqual([...last.changedFields].sort(), ['origin.locality', 'quantity.amount']);
  assert.equal(last.description, undefined);
  assert.ok(!JSON.stringify(last).includes('Mahrès'), 'old and new values are not recorded');

  const publicTrace = (await publicPage(batch.code)).body.data.trace;
  assert.equal(publicTrace.events.at(-1).type, 'batch_edited');
  assert.equal(publicTrace.events.at(-1).changedFields.length, 2);

  const noChange = (await patch(producer, batch, { productName: 'Olives Chemlali' })).body.data.batch;
  assert.equal(noChange.revision, 1, 'a no-op edit leaves no trace');
  assert.equal(noChange.events.length, updated.events.length);
});

test('protected fields cannot be edited', async () => {
  const batch = await create();
  const attempts = [
    { code: 'AAAAAAAAAA' },
    { producer: other.user.id },
    { revision: 99 },
    { events: [] },
    { harvestDate: dayOffset(3) },
    {},
  ];
  for (const body of attempts) {
    assert.equal((await patch(producer, batch, body)).status, 400, JSON.stringify(body));
  }
  const stored = await AgriculturalBatch.findById(batch.id);
  assert.equal(stored.code, batch.code);
  assert.equal(stored.revision, 0);
});

// ---------------------------------------------------------------- the history

test('producers add declared steps, in date order, but cannot forge system steps', async () => {
  const batch = await create();
  const types = ['storage', 'processing', 'packaging', 'self_declared_check', 'transport_handover', 'listed_for_sale', 'note'];
  for (const type of types) {
    assert.equal((await addEvent(producer, batch, { type, description: `Étape ${type}` })).status, 201, type);
  }

  const backdated = await addEvent(producer, batch, {
    type: 'note',
    description: 'Ajoutée après coup',
    occurredAt: dayOffset(-5),
  });
  assert.equal(backdated.body.data.batch.events[0].description, 'Ajoutée après coup', 'sorted by date');
  assert.equal(backdated.body.data.batch.events[0].source, 'producer');

  const bad = [
    { type: 'batch_created', description: 'x' },
    { type: 'batch_edited', description: 'x' },
    { type: 'hacked', description: 'x' },
    { type: 'note' },
    { type: 'note', description: '' },
    { type: 'note', description: 'x', source: 'admin' },
    { type: 'note', description: 'x', actor: other.user.id },
    { type: 'note', description: 'x', occurredAt: dayOffset(2) },
  ];
  for (const body of bad) {
    assert.equal((await addEvent(producer, batch, body)).status, 400, JSON.stringify(body));
  }
});

test('history entries can never be modified or deleted, through the API or the model', async () => {
  const batch = await create();

  assert.equal((await api.patch(`${URL}/${batch.id}/events/1`).set(bearer(producer.token)).send({})).status, 404);
  assert.equal((await api.delete(`${URL}/${batch.id}/events/1`).set(bearer(producer.token))).status, 404);
  assert.equal((await api.delete(`${URL}/${batch.id}`).set(bearer(producer.token))).status, 404);

  await assert.rejects(TraceabilityEvent.updateOne({}, { $set: { description: 'rewritten' } }), /append-only/);
  await assert.rejects(TraceabilityEvent.deleteMany({}), /append-only/);
  assert.equal(await TraceabilityEvent.countDocuments({ batch: batch.id }), 1);
});

// ---------------------------------------------------------------- archiving

test('an archived batch stays public but is read-only until reactivated', async () => {
  const batch = await create();

  const archivedRes = await patch(producer, batch, { status: 'archived' });
  assert.equal(archivedRes.status, 200);
  assert.equal(archivedRes.body.data.batch.status, 'archived');
  assert.equal(archivedRes.body.data.batch.events.at(-1).changedFields[0], 'status');

  assert.equal((await publicPage(batch.code)).body.data.trace.status, 'archived');

  const blockedEvent = await addEvent(producer, batch, { type: 'note', description: 'Trop tard' });
  assert.equal(blockedEvent.status, 409);
  assert.equal(blockedEvent.body.error.code, 'BATCH_ARCHIVED');
  assert.equal((await patch(producer, batch, { productName: 'Autre' })).status, 409);

  assert.equal((await patch(producer, batch, { status: 'active' })).status, 200);
  assert.equal((await addEvent(producer, batch, { type: 'note', description: 'De retour' })).status, 201);
});

test('"my batches" lists only my own, with filters and pagination', async () => {
  const owner = await loginAs(await registerAndVerify());
  const first = await create(owner);
  const second = await create(owner);
  await patch(owner, second, { status: 'archived' });
  await create(other);

  const all = await api.get(URL).set(bearer(owner.token));
  assert.deepEqual(all.body.data.items.map((entry) => entry.id).sort(), [first.id, second.id].sort());

  const archivedOnly = await api.get(`${URL}?status=archived`).set(bearer(owner.token));
  assert.deepEqual(archivedOnly.body.data.items.map((entry) => entry.id), [second.id]);

  const page2 = await api.get(`${URL}?limit=1&page=2`).set(bearer(owner.token));
  assert.equal(page2.body.data.items.length, 1);
  assert.equal(page2.body.data.pagination.total, 2);

  for (const query of ['?status=hacked', '?limit=1000', '?unknown=1']) {
    assert.equal((await api.get(`${URL}${query}`).set(bearer(owner.token))).status, 400, query);
  }
});