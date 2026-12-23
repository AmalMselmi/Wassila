import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { createTestContext, bearer } from '../helpers/context.js';

const ctx = await createTestContext('wassila_test_products');
const { api, models, registerAndVerify, loginAs, createAdmin } = ctx;
const { Product, AgriculturalBatch } = models;

const URL = '/api/v1/products';

before(() => ctx.start());
after(() => ctx.stop());

const validProduct = (overrides = {}) => ({
  title: 'Olives de table',
  category: 'olive-products',
  priceMillimes: 4500,
  unit: 'kg',
  quantityAvailable: 100,
  governorate: 'sfax',
  ...overrides,
});

const newSeller = async (overrides) => loginAs(await registerAndVerify(overrides));

async function create(session, overrides) {
  const res = await api.post(URL).set(bearer(session.token)).send(validProduct(overrides));
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data.product;
}

const patch = (session, id, body) => api.patch(`${URL}/${id}`).set(bearer(session.token)).send(body);

// ---------------------------------------------------------------- visibility

test('anyone can browse active products, and no private seller data is exposed', async () => {
  const credentials = await registerAndVerify({ gender: 'female' });
  const seller = await loginAs(credentials);
  const product = await create(seller);

  const list = await api.get(URL);
  assert.equal(list.status, 200);
  const item = list.body.data.items.find((entry) => entry.id === product.id);
  assert.ok(item, 'product is listed');
  assert.equal(item.seller.username, seller.user.username);
  assert.equal(item.status, undefined, 'status is not part of the public view');

  const text = JSON.stringify(list.body);
  for (const secret of [credentials.phone, '+216', 'gender', 'passwordHash', 'accountStatus']) {
    assert.ok(!text.includes(secret), `leaked: ${secret}`);
  }

  assert.equal((await api.get(`${URL}/${product.id}`)).status, 200);
  assert.equal((await api.get(`${URL}/${new mongoose.Types.ObjectId()}`)).status, 404);
  assert.equal((await api.get(`${URL}/not-an-id`)).status, 400);
});

// ---------------------------------------------------------------- who may create

test('only members and transporters can create products', async () => {
  const anonymous = await api.post(URL).send(validProduct());
  assert.equal(anonymous.status, 401);

  const admin = await createAdmin();
  const forbidden = await api.post(URL).set(bearer(admin.token)).send(validProduct());
  assert.equal(forbidden.status, 403);

  const member = await newSeller();
  const transporter = await newSeller({ role: 'transporter' });
  assert.ok(await create(member));
  assert.ok(await create(transporter));
});

test('the seller and region come from the account, not from the request', async () => {
  const seller = await newSeller({ governorate: 'tozeur' });
  const product = await create(seller, { governorate: undefined });
  assert.equal(product.governorate, 'tozeur');

  const stored = await Product.findById(product.id);
  assert.equal(stored.seller.toString(), seller.user.id);
});

test('invalid or malicious input is rejected', async () => {
  const seller = await newSeller();
  const bad = [
    ['seller injected', { seller: '507f1f77bcf86cd799439011' }],
    ['status injected', { status: 'active' }],
    ['unknown field', { isFeatured: true }],
    ['negative price', { priceMillimes: -1 }],
    ['decimal price', { priceMillimes: 10.5 }],
    ['price as text', { priceMillimes: '4500' }],
    ['absurd price', { priceMillimes: 999_999_999 }],
    ['negative quantity', { quantityAvailable: -5 }],
    ['unknown category', { category: 'weapons' }],
    ['operator in title', { title: { $ne: null } }],
    ['short title', { title: 'ab' }],
  ];
  for (const [label, overrides] of bad) {
    const res = await api.post(URL).set(bearer(seller.token)).send(validProduct(overrides));
    assert.equal(res.status, 400, label);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR', label);
  }
});

// ---------------------------------------------------------------- ownership (IDOR)

test('other users cannot edit or delete a product, and it stays unchanged', async () => {
  const owner = await newSeller();
  const intruder = await newSeller();
  const admin = await createAdmin();
  const product = await create(owner, { title: 'Dattes Deglet' });

  assert.equal((await patch(intruder, product.id, { title: 'Hacked' })).status, 404);
  assert.equal((await api.delete(`${URL}/${product.id}`).set(bearer(intruder.token))).status, 404);
  assert.equal((await patch(admin, product.id, { title: 'Hacked' })).status, 403);
  assert.equal((await api.patch(`${URL}/${product.id}`).send({ title: 'Hacked' })).status, 401);

  const stored = await Product.findById(product.id);
  assert.equal(stored.title, 'Dattes Deglet');
  assert.equal(stored.status, 'active');

  const own = await patch(owner, product.id, { title: 'Dattes Deglet Nour', priceMillimes: 15000 });
  assert.equal(own.status, 200);
  assert.equal(own.body.data.product.title, 'Dattes Deglet Nour');
  assert.equal(own.body.data.product.priceMillimes, 15000);
});

test('an edit cannot change the owner, the status directly, or add unknown fields', async () => {
  const owner = await newSeller();
  const other = await newSeller();
  const product = await create(owner);

  const attempts = [
    { seller: other.user.id },
    { status: 'removed' },
    { status: 'sold_out' },
    { images: ['x.png'] },
    {},
  ];
  for (const body of attempts) {
    const res = await patch(owner, product.id, body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  const stored = await Product.findById(product.id);
  assert.equal(stored.seller.toString(), owner.user.id);
  assert.equal(stored.status, 'active');
});

// ---------------------------------------------------------------- stock status

test('stock decides active or sold out, and pausing is respected', async () => {
  const owner = await newSeller();
  const product = await create(owner, { quantityAvailable: 5 });

  assert.equal((await patch(owner, product.id, { quantityAvailable: 0 })).body.data.product.status, 'sold_out');
  assert.equal((await patch(owner, product.id, { quantityAvailable: 10 })).body.data.product.status, 'active');

  assert.equal((await patch(owner, product.id, { status: 'paused' })).body.data.product.status, 'paused');
  assert.equal((await api.get(`${URL}/${product.id}`)).status, 404, 'paused products are hidden');

  assert.equal((await patch(owner, product.id, { quantityAvailable: 20 })).body.data.product.status, 'paused');
  assert.equal((await patch(owner, product.id, { status: 'active' })).body.data.product.status, 'active');
  assert.equal((await api.get(`${URL}/${product.id}`)).status, 200);

  const empty = await create(owner, { quantityAvailable: 0 });
  assert.equal(empty.status, 'sold_out');
  const soldOutList = await api.get(URL);
  assert.ok(!soldOutList.body.data.items.some((entry) => entry.id === empty.id), 'sold out is not listed');
  assert.equal((await api.get(`${URL}/${empty.id}`)).status, 200, 'but its page still opens');
});

// ---------------------------------------------------------------- removal and "mine"

test('removing a product hides it everywhere, and it cannot be removed twice', async () => {
  const owner = await newSeller();
  const product = await create(owner);

  assert.equal((await api.delete(`${URL}/${product.id}`).set(bearer(owner.token))).status, 204);

  assert.equal((await api.get(`${URL}/${product.id}`)).status, 404);
  const list = await api.get(URL);
  assert.ok(!list.body.data.items.some((entry) => entry.id === product.id));
  const mine = await api.get(`${URL}/mine`).set(bearer(owner.token));
  assert.ok(!mine.body.data.items.some((entry) => entry.id === product.id));

  assert.equal((await api.delete(`${URL}/${product.id}`).set(bearer(owner.token))).status, 404);
  assert.equal((await patch(owner, product.id, { title: 'Back again' })).status, 404);
  assert.equal((await Product.findById(product.id)).status, 'removed', 'kept for history');
});

test('"my products" shows only my own products, including paused ones', async () => {
  const owner = await newSeller();
  const other = await newSeller();
  const mine = await create(owner);
  const paused = await create(owner, { title: 'En pause' });
  await patch(owner, paused.id, { status: 'paused' });
  await create(other, { title: 'Pas à moi' });

  const res = await api.get(`${URL}/mine`).set(bearer(owner.token));
  assert.equal(res.status, 200);
  const ids = res.body.data.items.map((entry) => entry.id).sort();
  assert.deepEqual(ids, [mine.id, paused.id].sort());
  assert.ok(res.body.data.items.every((entry) => entry.status), 'own view includes the status');

  assert.equal((await api.get(`${URL}/mine`)).status, 401);
  const admin = await createAdmin();
  assert.equal((await api.get(`${URL}/mine`).set(bearer(admin.token))).status, 403);
});

// ---------------------------------------------------------------- filters, search, pagination

test('filters, text search, sorting and pagination', async () => {
  const seller = await newSeller();
  await create(seller, { title: 'Zebra olives', category: 'olive-products', governorate: 'sfax', priceMillimes: 3000 });
  await create(seller, { title: 'Zebra dattes', category: 'dates', governorate: 'tozeur', priceMillimes: 9000 });
  await create(seller, { title: 'Zebra miel', category: 'honey', governorate: 'sousse', priceMillimes: 5000 });

  const bySearch = await api.get(`${URL}?q=zebra&sort=price_asc`);
  assert.equal(bySearch.status, 200);
  assert.deepEqual(
    bySearch.body.data.items.map((entry) => entry.priceMillimes),
    [3000, 5000, 9000]
  );

  const byPriceDesc = await api.get(`${URL}?q=zebra&sort=price_desc`);
  assert.equal(byPriceDesc.body.data.items[0].priceMillimes, 9000);

  assert.equal((await api.get(`${URL}?q=zebra&category=dates`)).body.data.items.length, 1);
  assert.equal((await api.get(`${URL}?q=zebra&governorate=sfax`)).body.data.items.length, 1);
  assert.equal((await api.get(`${URL}?q=introuvable`)).body.data.items.length, 0);

  const page2 = await api.get(`${URL}?q=zebra&limit=2&page=2&sort=price_asc`);
  assert.equal(page2.body.data.items.length, 1);
  assert.equal(page2.body.data.pagination.total, 3);
  assert.equal(page2.body.data.pagination.pages, 2);
});

test('listing queries are validated (limits, unknown parameters, operator injection)', async () => {
  const bad = [
    '?limit=1000',
    '?page=0',
    '?sort=random',
    '?unknown=1',
    '?category=weapons',
    '?category[$ne]=dates',
    '?q=a',
  ];
  for (const query of bad) {
    const res = await api.get(`${URL}${query}`);
    assert.equal(res.status, 400, query);
  }
});

// ---------------------------------------------------------------- batch link

test('a product can only be linked to the seller’s own traceability batch', async () => {
  const owner = await newSeller();
  const other = await newSeller();
  const batchData = (producer) => ({
    producer,
    productName: 'Lot de test',
    category: 'olive-products',
    origin: { governorate: 'sfax' },
    harvestDate: new Date(Date.now() - 24 * 60 * 60 * 1000),
    quantity: { amount: 10, unit: 'kg' },
  });
  const ownBatch = await AgriculturalBatch.create(batchData(owner.user.id));
  const foreignBatch = await AgriculturalBatch.create(batchData(other.user.id));

  const linked = await create(owner, { batch: String(ownBatch._id) });
  assert.equal(linked.batchCode, ownBatch.code);
  assert.equal((await api.get(`${URL}/${linked.id}`)).body.data.product.batchCode, ownBatch.code);

  const stolen = await api.post(URL).set(bearer(owner.token)).send(validProduct({ batch: String(foreignBatch._id) }));
  assert.equal(stolen.status, 400);
  assert.equal(stolen.body.error.code, 'INVALID_BATCH');

  const stolenEdit = await patch(owner, linked.id, { batch: String(foreignBatch._id) });
  assert.equal(stolenEdit.status, 400);

  const unlinked = await patch(owner, linked.id, { batch: null });
  assert.equal(unlinked.status, 200);
  assert.equal(unlinked.body.data.product.batchCode, null);
});


test('a seller can load their own paused product for editing, but nobody else can', async () => {
  const owner = await newSeller();
  const other = await newSeller();
  const product = await create(owner);
  await patch(owner, product.id, { status: 'paused' });

  const own = await api.get(`${URL}/mine/${product.id}`).set(bearer(owner.token));
  assert.equal(own.status, 200);
  assert.equal(own.body.data.product.status, 'paused');

  assert.equal((await api.get(`${URL}/mine/${product.id}`).set(bearer(other.token))).status, 404);
  assert.equal((await api.get(`${URL}/mine/${product.id}`)).status, 401);
  assert.equal((await api.get(`${URL}/mine/not-an-id`).set(bearer(owner.token))).status, 400);
});