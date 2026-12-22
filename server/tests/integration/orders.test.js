import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { createTestContext, bearer } from '../helpers/context.js';

const ctx = await createTestContext('wassila_test_orders');
const { api, models, registerAndVerify, loginAs, createAdmin } = ctx;
const { Product, Order, AuditLog } = models;

const URL = '/api/v1/orders';
const PRODUCTS = '/api/v1/products';

let sellerCreds;
let buyerCreds;
let seller;
let buyer;
let buyer2;
let outsider;
let admin;

before(async () => {
  await ctx.start();
  sellerCreds = await registerAndVerify();
  seller = await loginAs(sellerCreds);
  buyerCreds = await registerAndVerify();
  buyer = await loginAs(buyerCreds);
  buyer2 = await loginAs(await registerAndVerify());
  outsider = await loginAs(await registerAndVerify());
  admin = await createAdmin();
});
after(() => ctx.stop());

// ---------------------------------------------------------------- helpers

async function newProduct(overrides = {}) {
  const res = await api
    .post(PRODUCTS)
    .set(bearer(seller.token))
    .send({
      title: 'Olives de table',
      category: 'olive-products',
      priceMillimes: 4500,
      unit: 'kg',
      quantityAvailable: 100,
      ...overrides,
    });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data.product;
}

const place = (session, product, quantity = 2, extra = {}) =>
  api.post(URL).set(bearer(session.token)).send({ productId: product.id, quantity, ...extra });

async function placed(session, product, quantity = 2) {
  const res = await place(session, product, quantity);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data.order;
}

function act(session, order, action, body) {
  const request = api.post(`${URL}/${order.id}/${action}`).set(bearer(session.token));
  return body === undefined ? request : request.send(body);
}

async function ok(session, order, action, body) {
  const res = await act(session, order, action, body);
  assert.equal(res.status, 200, `${action}: ${JSON.stringify(res.body)}`);
  return res.body.data;
}

const stockOf = async (product) => (await Product.findById(product.id)).quantityAvailable;
const statusOf = async (order) => (await Order.findById(order.id)).status;

// ---------------------------------------------------------------- creating orders

test('a buyer orders an active product: price and seller come from the product, stock is untouched', async () => {
  const product = await newProduct();
  const res = await place(buyer, product, 3);

  assert.equal(res.status, 201, JSON.stringify(res.body));
  const order = res.body.data.order;
  assert.equal(order.status, 'pending');
  assert.equal(order.myRole, 'buyer');
  assert.equal(order.unitPriceMillimes, 4500);
  assert.equal(order.totalMillimes, 13500);
  assert.match(order.code, /^ORD-\d{4}-[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(order.productSnapshot.title, 'Olives de table');
  assert.equal(order.counterpart.username, seller.user.username);
  assert.equal(await stockOf(product), 100, 'pending orders do not hold stock');
});

test('ordering rules: own product, anonymous, administrator, minimum, stock, duplicates, hidden products', async () => {
  const product = await newProduct({ quantityAvailable: 10, minOrderQuantity: 5 });

  assert.equal((await place(seller, product, 5)).status, 400, 'own product');
  assert.equal((await api.post(URL).send({ productId: product.id, quantity: 5 })).status, 401);
  assert.equal((await place(admin, product, 5)).status, 403);

  const low = await place(buyer, product, 2);
  assert.equal(low.status, 400);
  assert.equal(low.body.error.code, 'BELOW_MINIMUM');

  const high = await place(buyer, product, 11);
  assert.equal(high.status, 409);
  assert.equal(high.body.error.code, 'INSUFFICIENT_STOCK');

  assert.equal((await place(buyer, product, 5)).status, 201);
  const duplicate = await place(buyer, product, 5);
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, 'ORDER_ALREADY_OPEN');

  const paused = await newProduct();
  await api.patch(`${PRODUCTS}/${paused.id}`).set(bearer(seller.token)).send({ status: 'paused' });
  assert.equal((await place(buyer, paused)).status, 404);

  const removed = await newProduct();
  await api.delete(`${PRODUCTS}/${removed.id}`).set(bearer(seller.token));
  assert.equal((await place(buyer, removed)).status, 404);
});

test('order requests with forged or malformed data are rejected', async () => {
  const product = await newProduct();
  const bad = [
    ['negative quantity', { quantity: -1 }],
    ['zero quantity', { quantity: 0 }],
    ['quantity as text', { quantity: '2' }],
    ['absurd quantity', { quantity: 1e9 }],
    ['price injected', { unitPriceMillimes: 1 }],
    ['total injected', { totalMillimes: 1 }],
    ['buyer injected', { buyer: outsider.user.id }],
    ['seller injected', { seller: outsider.user.id }],
    ['status injected', { status: 'accepted' }],
    ['operator as product', { productId: { $ne: null } }],
    ['malformed product id', { productId: 'abc' }],
    ['unknown delivery method', { delivery: { method: 'drone' } }],
    ['unknown field', { isPaid: true }],
  ];
  for (const [label, overrides] of bad) {
    const res = await place(buyer, product, 2, overrides);
    assert.equal(res.status, 400, label);
  }
  assert.equal(await Order.countDocuments({ product: product.id }), 0);
});

// ---------------------------------------------------------------- privacy and ownership

test('only the two parties can see an order (outsiders get 404, administrators get 403)', async () => {
  const product = await newProduct();
  const order = await placed(buyer, product);

  assert.equal((await api.get(`${URL}/${order.id}`).set(bearer(buyer.token))).status, 200);
  assert.equal((await api.get(`${URL}/${order.id}`).set(bearer(seller.token))).status, 200);
  assert.equal((await api.get(`${URL}/${order.id}`).set(bearer(outsider.token))).status, 404);
  assert.equal((await api.get(`${URL}/${order.id}`).set(bearer(admin.token))).status, 403);
  assert.equal((await api.get(`${URL}/${order.id}`)).status, 401);
  assert.equal((await api.get(`${URL}/not-an-id`).set(bearer(buyer.token))).status, 400);
  assert.equal((await api.get(`${URL}/${new mongoose.Types.ObjectId()}`).set(bearer(buyer.token))).status, 404);
});

test('an outsider cannot act on someone else’s order, and it stays unchanged', async () => {
  const product = await newProduct();
  const order = await placed(buyer, product);

  for (const action of ['accept', 'reject', 'cancel', 'prepare', 'dispatch']) {
    const res = await act(outsider, order, action);
    assert.equal(res.status, 404, action);
  }
  assert.equal((await act(outsider, order, 'counter-offer', { quantity: 1 })).status, 404);
  assert.equal(await statusOf(order), 'pending');
  assert.equal(await stockOf(product), 100);
});

test('lists show only my own orders, and never contain phone numbers', async () => {
  const product = await newProduct();
  const order = await placed(buyer, product);
  await ok(seller, order, 'accept'); // after acceptance phones are visible on the order itself

  const asBuyer = await api.get(URL).set(bearer(buyer.token));
  assert.ok(asBuyer.body.data.items.some((entry) => entry.id === order.id));
  const asSeller = await api.get(`${URL}?as=seller`).set(bearer(seller.token));
  assert.ok(asSeller.body.data.items.some((entry) => entry.id === order.id));
  assert.ok(!(await api.get(`${URL}?as=seller`).set(bearer(buyer.token))).body.data.items.some((entry) => entry.id === order.id));
  assert.equal((await api.get(URL).set(bearer(outsider.token))).body.data.items.length, 0);

  const text = JSON.stringify([asBuyer.body, asSeller.body]);
  assert.ok(!text.includes(buyerCreds.phone) && !text.includes(sellerCreds.phone), 'no phone in lists');
  assert.ok(!text.includes('deliveryToken'));

  for (const query of ['?as=other', '?limit=1000', '?status=hacked', '?unknown=1', '?as[$ne]=buyer']) {
    assert.equal((await api.get(`${URL}${query}`).set(bearer(buyer.token))).status, 400, query);
  }
});

test('phone numbers are shared only after the seller accepts, and only with the other party', async () => {
  const product = await newProduct();
  const order = await placed(buyer, product);
  const sellerPhone = `+216${sellerCreds.phone}`;
  const buyerPhone = `+216${buyerCreds.phone}`;

  const before = JSON.stringify((await api.get(`${URL}/${order.id}`).set(bearer(buyer.token))).body);
  assert.ok(!before.includes(sellerPhone) && !before.includes(buyerPhone));

  await ok(seller, order, 'accept');

  const asBuyer = (await api.get(`${URL}/${order.id}`).set(bearer(buyer.token))).body.data.order;
  const asSeller = (await api.get(`${URL}/${order.id}`).set(bearer(seller.token))).body.data.order;
  assert.equal(asBuyer.counterpart.phone, sellerPhone);
  assert.equal(asSeller.counterpart.phone, buyerPhone);
  assert.ok(!JSON.stringify(asBuyer).includes(buyerPhone), 'a user never gets their own number echoed');

  assert.equal((await api.get(`${URL}/${order.id}`).set(bearer(outsider.token))).status, 404);
});

// ---------------------------------------------------------------- state machine

test('accepting reserves stock; the wrong party or the wrong state is refused', async () => {
  const product = await newProduct({ quantityAvailable: 50 });
  const order = await placed(buyer, product, 10);

  assert.equal((await act(buyer, order, 'accept')).status, 403, 'buyer cannot accept a new order');
  assert.equal((await act(seller, order, 'cancel')).status, 403, 'seller cannot cancel a pending order');
  assert.equal((await act(seller, order, 'prepare')).status, 409, 'cannot prepare before accepting');
  assert.equal((await act(seller, order, 'dispatch')).status, 409, 'cannot dispatch before accepting');
  assert.equal(await stockOf(product), 50);

  const accepted = (await ok(seller, order, 'accept')).order;
  assert.equal(accepted.status, 'accepted');
  assert.equal(await stockOf(product), 40);

  const again = await act(seller, order, 'accept');
  assert.equal(again.status, 409, 'cannot accept twice');
  assert.equal(await stockOf(product), 40, 'stock is reserved only once');

  assert.equal((await act(buyer, order, 'prepare')).status, 403, 'only the seller prepares');
  assert.equal((await act(seller, order, 'reject')).status, 409, 'cannot reject after accepting');
});

test('two sellers’ accepts racing for the last units: exactly one wins and stock never goes negative', async () => {
  const product = await newProduct({ quantityAvailable: 5 });
  const first = await placed(buyer, product, 5);
  const second = await placed(buyer2, product, 5);

  const results = await Promise.all([act(seller, first, 'accept'), act(seller, second, 'accept')]);

  assert.deepEqual(results.map((res) => res.status).sort(), [200, 409]);
  const failed = results.find((res) => res.status === 409);
  assert.equal(failed.body.error.code, 'INSUFFICIENT_STOCK');

  const stored = await Product.findById(product.id);
  assert.equal(stored.quantityAvailable, 0);
  assert.equal(stored.status, 'sold_out');
  assert.equal(await Order.countDocuments({ product: product.id, status: 'accepted' }), 1);
  assert.equal(await Order.countDocuments({ product: product.id, status: 'pending' }), 1);
});

test('accepting is refused when the stock is no longer enough', async () => {
  const product = await newProduct({ quantityAvailable: 10 });
  const big = await placed(buyer, product, 8);
  const small = await placed(buyer2, product, 5);
  await ok(seller, big, 'accept');

  const res = await act(seller, small, 'accept');
  assert.equal(res.status, 409);
  assert.equal(await stockOf(product), 2);
  assert.equal(await statusOf(small), 'pending');
});

test('the seller can reject a new order with a reason, and then nothing more can happen to it', async () => {
  const product = await newProduct();
  const order = await placed(buyer, product);

  const rejected = (await ok(seller, order, 'reject', { reason: 'Plus disponible' })).order;
  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.rejectedReason, 'Plus disponible');
  assert.equal((await api.get(`${URL}/${order.id}`).set(bearer(buyer.token))).body.data.order.rejectedReason, 'Plus disponible');

  for (const action of ['accept', 'reject', 'cancel', 'prepare']) {
    assert.equal((await act(seller, order, action)).status, 409, action);
  }
  assert.equal((await act(buyer, order, 'cancel')).status, 409);
  assert.equal(await stockOf(product), 100);

  const noReason = await placed(buyer2, await newProduct());
  assert.equal((await act(seller, noReason, 'reject')).status, 200, 'no body at all is fine');
  const tooLong = await placed(buyer2, await newProduct());
  assert.equal((await act(seller, tooLong, 'reject', { reason: 'x'.repeat(301) })).status, 400);
  assert.equal((await act(seller, tooLong, 'reject', { reason: 'ok', status: 'accepted' })).status, 400);
});

test('counter-offer: the seller proposes, only the buyer can accept, and the stock follows the new quantity', async () => {
  const product = await newProduct({ priceMillimes: 5000, quantityAvailable: 20 });
  const order = await placed(buyer, product, 10);

  assert.equal((await act(seller, order, 'counter-offer', {})).status, 400, 'empty proposal');
  assert.equal((await act(seller, order, 'counter-offer', { quantity: -1 })).status, 400);
  assert.equal((await act(buyer, order, 'counter-offer', { quantity: 5 })).status, 403, 'buyer cannot counter');

  const countered = (await ok(seller, order, 'counter-offer', { quantity: 6, unitPriceMillimes: 4000, message: 'Stock limité' })).order;
  assert.equal(countered.status, 'counter_offered');
  assert.equal(countered.counterOffer.quantity, 6);
  assert.equal(await stockOf(product), 20, 'a proposal reserves nothing');

  assert.equal((await act(seller, order, 'accept')).status, 403, 'the seller cannot accept their own proposal');
  assert.equal((await act(seller, order, 'cancel')).status, 403);

  const accepted = (await ok(buyer, order, 'accept')).order;
  assert.equal(accepted.status, 'accepted');
  assert.equal(accepted.quantity, 6);
  assert.equal(accepted.unitPriceMillimes, 4000);
  assert.equal(accepted.totalMillimes, 24000);
  assert.equal(await stockOf(product), 14);

  const declined = await placed(buyer2, await newProduct());
  await ok(seller, declined, 'counter-offer', { unitPriceMillimes: 100 });
  assert.equal((await ok(buyer2, declined, 'cancel', { reason: 'Trop cher' })).order.status, 'cancelled');
});

// ---------------------------------------------------------------- delivery

test('delivery needs the buyer, logged in, with the seller’s code, and the code works once', async () => {
  const product = await newProduct();
  const order = await placed(buyer, product, 4);
  const other = await placed(buyer2, product, 1);
  await ok(seller, order, 'accept');

  const fake = 'A'.repeat(43);
  assert.equal((await act(buyer, order, 'confirm-delivery', { token: fake })).status, 409, 'not dispatched yet');

  await ok(seller, order, 'prepare');
  const dispatched = await ok(seller, order, 'dispatch');
  const token = dispatched.deliveryToken;
  assert.equal(dispatched.order.status, 'dispatched');
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);

  const stored = await Order.findById(order.id).select('+deliveryTokenHash');
  assert.notEqual(stored.deliveryTokenHash, token, 'only a hash is stored');
  assert.match(stored.deliveryTokenHash, /^[a-f0-9]{64}$/);
  const read = JSON.stringify((await api.get(`${URL}/${order.id}`).set(bearer(buyer.token))).body);
  assert.ok(!read.includes(token) && !read.includes(stored.deliveryTokenHash), 'never shown again');

  assert.equal((await act(outsider, order, 'confirm-delivery', { token })).status, 404, 'an outsider with the code');
  assert.equal((await act(seller, order, 'confirm-delivery', { token })).status, 403, 'the seller cannot confirm');
  assert.equal((await act(admin, order, 'confirm-delivery', { token })).status, 403);

  const wrong = await act(buyer, order, 'confirm-delivery', { token: fake });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.error.code, 'INVALID_DELIVERY_TOKEN');
  assert.equal((await act(buyer, order, 'confirm-delivery', { token: 'short' })).status, 400);
  assert.equal((await act(buyer, order, 'confirm-delivery', { token: { $ne: null } })).status, 400);

  await ok(seller, other, 'accept');
  await ok(seller, other, 'prepare');
  const otherToken = (await ok(seller, other, 'dispatch')).deliveryToken;
  assert.equal((await act(buyer, order, 'confirm-delivery', { token: otherToken })).status, 400, 'a code from another order');
  assert.equal(await statusOf(order), 'dispatched');

  const delivered = (await ok(buyer, order, 'confirm-delivery', { token })).order;
  assert.equal(delivered.status, 'delivered');
  assert.ok(delivered.deliveredAt);
  assert.equal((await Order.findById(order.id).select('+deliveryTokenHash')).deliveryTokenHash, undefined);

  assert.equal((await act(buyer, order, 'confirm-delivery', { token })).status, 409, 'the code works once');
  assert.equal((await act(seller, order, 'cancel')).status, 409, 'a delivered order is final');
  assert.equal(await stockOf(product), 95, 'delivered orders keep the stock removed');

  assert.ok(await AuditLog.exists({ action: 'order.delivery_confirm', outcome: 'failure' }));
  assert.ok(await AuditLog.exists({ action: 'order.delivery_confirm', outcome: 'success' }));
});

test('a lost or expired delivery code can be replaced by the seller, and the old one stops working', async () => {
  const product = await newProduct();
  const order = await placed(buyer, product);
  assert.equal((await act(seller, order, 'delivery-token')).status, 409, 'nothing to reissue before dispatch');

  await ok(seller, order, 'accept');
  await ok(seller, order, 'prepare');
  const first = (await ok(seller, order, 'dispatch')).deliveryToken;

  assert.equal((await act(buyer, order, 'delivery-token')).status, 403, 'the buyer cannot issue codes');
  assert.equal((await act(outsider, order, 'delivery-token')).status, 404);

  await Order.collection.updateOne(
    { _id: new mongoose.Types.ObjectId(order.id) },
    { $set: { deliveryTokenExpiresAt: new Date(Date.now() - 1000) } }
  );
  assert.equal((await act(buyer, order, 'confirm-delivery', { token: first })).status, 400, 'expired');

  const second = (await ok(seller, order, 'delivery-token')).deliveryToken;
  assert.notEqual(second, first);
  assert.equal((await act(buyer, order, 'confirm-delivery', { token: first })).status, 400, 'old code is dead');
  assert.equal((await act(buyer, order, 'confirm-delivery', { token: second })).status, 200);
  assert.ok(await AuditLog.exists({ action: 'order.delivery_token_reissue' }));
});

// ---------------------------------------------------------------- cancelling

test('cancelling an accepted order returns the stock, and a sold-out product becomes available again', async () => {
  const product = await newProduct({ quantityAvailable: 5 });
  const order = await placed(buyer, product, 5);

  await ok(seller, order, 'accept');
  let stored = await Product.findById(product.id);
  assert.equal(stored.quantityAvailable, 0);
  assert.equal(stored.status, 'sold_out');

  const cancelled = (await ok(seller, order, 'cancel', { reason: 'Récolte perdue' })).order;
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.cancelledBy, 'seller');

  stored = await Product.findById(product.id);
  assert.equal(stored.quantityAvailable, 5);
  assert.equal(stored.status, 'active');

  assert.equal((await act(seller, order, 'cancel')).status, 409, 'cannot cancel twice');
  assert.equal(await stockOf(product), 5, 'stock is returned only once');
  assert.ok(await AuditLog.exists({ action: 'order.cancel', outcome: 'success' }));
});

test('who may cancel depends on the status: the buyer early on, the seller once preparing, nobody after dispatch', async () => {
  const product = await newProduct({ quantityAvailable: 30 });

  const pending = await placed(buyer, product, 2);
  assert.equal((await act(seller, pending, 'cancel')).status, 403);
  assert.equal((await ok(buyer, pending, 'cancel')).order.cancelledBy, 'buyer');
  assert.equal(await stockOf(product), 30, 'cancelling a pending order touches no stock');

  const order = await placed(buyer, product, 4);
  await ok(seller, order, 'accept');
  await ok(seller, order, 'prepare');
  assert.equal((await act(buyer, order, 'cancel')).status, 403, 'the buyer cannot cancel once preparing');
  assert.equal(await statusOf(order), 'preparing');

  await ok(seller, order, 'dispatch');
  assert.equal((await act(seller, order, 'cancel')).status, 409, 'nobody can cancel after dispatch');
  assert.equal((await act(buyer, order, 'cancel')).status, 409);
  assert.equal(await stockOf(product), 26);

  const history = (await api.get(`${URL}/${order.id}`).set(bearer(buyer.token))).body.data.order.statusHistory;
  assert.deepEqual(
    history.map((entry) => entry.status),
    ['pending', 'accepted', 'preparing', 'dispatched']
  );
  assert.deepEqual(
    history.map((entry) => entry.by),
    ['buyer', 'seller', 'seller', 'seller']
  );
});