import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createTestContext, bearer } from '../helpers/context.js';

const ctx = await createTestContext('wassila_test_notifications');
const { api, models, registerAndVerify, loginAs, createAdmin } = ctx;
const { Notification } = models;
const { notify } = await import('../../src/services/notification.service.js');

const URL = '/api/v1/notifications';
const inDays = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

let sellerCreds;
let seller;
let buyerCreds;
let buyer;
let driver;
let outsider;
let admin;

before(async () => {
  await ctx.start();
  sellerCreds = await registerAndVerify();
  seller = await loginAs(sellerCreds);
  buyerCreds = await registerAndVerify();
  buyer = await loginAs(buyerCreds);
  driver = await loginAs(await registerAndVerify({ role: 'transporter' }));
  outsider = await loginAs(await registerAndVerify());
  admin = await createAdmin();
});
after(() => ctx.stop());

// ---------------------------------------------------------------- helpers

const inbox = async (session, query = '') => (await api.get(`${URL}${query}`).set(bearer(session.token))).body.data;
const count = async (session) => (await api.get(`${URL}/unread-count`).set(bearer(session.token))).body.data.count;

async function newOrder() {
  const product = await api
    .post('/api/v1/products')
    .set(bearer(seller.token))
    .send({ title: 'Olives', category: 'olive-products', priceMillimes: 4500, unit: 'kg', quantityAvailable: 50 });
  const order = await api
    .post('/api/v1/orders')
    .set(bearer(buyer.token))
    .send({ productId: product.body.data.product.id, quantity: 3 });
  assert.equal(order.status, 201, JSON.stringify(order.body));
  return order.body.data.order;
}

// ---------------------------------------------------------------- the API

test('each user sees only their own notifications, with counts, filters and pagination', async () => {
  const owner = await loginAs(await registerAndVerify());
  for (let i = 0; i < 3; i += 1) await notify(owner.user.id, 'order_updated', { data: { code: `ORD-${i}`, status: 'accepted' } });
  await notify(outsider.user.id, 'order_updated', { data: { code: 'ORD-OTHER' } });

  assert.equal(await count(owner), 3);
  const list = await inbox(owner);
  assert.equal(list.items.length, 3);
  assert.ok(!JSON.stringify(list).includes('ORD-OTHER'));
  assert.equal(list.items[0].read, false);

  const page2 = await inbox(owner, '?limit=2&page=2');
  assert.equal(page2.items.length, 1);
  assert.equal(page2.pagination.total, 3);

  for (const query of ['?unread=false', '?limit=1000', '?unknown=1', '?unread[$ne]=true']) {
    assert.equal((await api.get(`${URL}${query}`).set(bearer(owner.token))).status, 400, query);
  }
  assert.equal((await api.get(URL)).status, 401);
  assert.equal((await api.get(URL).set(bearer(admin.token))).status, 200, 'administrators have their own inbox');
});

test('marking as read works only on your own notifications, once or all at once', async () => {
  const owner = await loginAs(await registerAndVerify());
  await notify(owner.user.id, 'trip_accepted', { link: '/trip-requests/abc' });
  await notify(owner.user.id, 'trip_accepted');
  const [first] = (await inbox(owner)).items;

  assert.equal((await api.post(`${URL}/${first.id}/read`).set(bearer(outsider.token))).status, 404, 'not yours');
  assert.equal(await count(owner), 2);
  assert.equal((await api.post(`${URL}/${first.id}/read`).set(bearer(owner.token))).body.data.notification.read, true);
  assert.equal((await api.post(`${URL}/${first.id}/read`).set(bearer(owner.token))).status, 200, 'idempotent');
  assert.equal(await count(owner), 1);
  assert.equal((await inbox(owner, '?unread=true')).items.length, 1);

  assert.equal((await api.post(`${URL}/not-an-id/read`).set(bearer(owner.token))).status, 400);
  const all = await api.post(`${URL}/read-all`).set(bearer(owner.token));
  assert.equal(all.body.data.updated, 1);
  assert.equal(await count(owner), 0);
  assert.equal(await count(outsider), 1, 'read-all never touches other people’s notifications');
});

test('creating a notification never throws, ignores unknown types, and keeps sensitive keys out', async () => {
  const owner = await loginAs(await registerAndVerify());
  await assert.doesNotReject(notify(owner.user.id, 'not_a_type'));
  await assert.doesNotReject(notify(undefined, 'order_updated'));
  await assert.doesNotReject(notify(owner.user.id, 'order_updated', { link: 'https://evil.example' }), 'an invalid link is dropped silently');
  assert.equal(await Notification.countDocuments({ user: owner.user.id }), 0);

  await notify(owner.user.id, 'order_updated', { data: { code: 'ORD-1', phone: '+21620000001', token: 'secret', nested: { a: 1 } } });
  const stored = await Notification.findOne({ user: owner.user.id }).lean();
  assert.deepEqual(stored.data, { code: 'ORD-1' });
});

// ---------------------------------------------------------------- notifications created by events

test('orders: the seller hears about a new order, the buyer about each decision, nobody about their own action', async () => {
  const sellerBefore = await count(seller);
  const buyerBefore = await count(buyer);
  const order = await newOrder();

  assert.equal(await count(seller), sellerBefore + 1);
  assert.equal(await count(buyer), buyerBefore, 'the buyer is not notified of their own order');
  const created = (await inbox(seller)).items[0];
  assert.equal(created.type, 'order_requested');
  assert.equal(created.data.code, order.code);
  assert.equal(created.link, `/orders/${order.id}`);

  await api.post(`/api/v1/orders/${order.id}/accept`).set(bearer(seller.token));
  assert.equal(await count(buyer), buyerBefore + 1);
  const accepted = (await inbox(buyer)).items[0];
  assert.equal(accepted.type, 'order_updated');
  assert.equal(accepted.data.status, 'accepted');
  assert.equal(await count(seller), sellerBefore + 1, 'the seller is not notified of their own action');

  const everything = JSON.stringify([await inbox(seller), await inbox(buyer)]);
  assert.ok(!everything.includes(sellerCreds.phone) && !everything.includes(buyerCreds.phone), 'no phone numbers');
  assert.equal(await count(outsider), 1, 'an outsider hears nothing about it');
});

test('failed actions create no notification', async () => {
  const order = await newOrder();
  const sellerBefore = await count(seller);
  const buyerBefore = await count(buyer);

  await api.post(`/api/v1/orders/${order.id}/accept`).set(bearer(buyer.token)); // the buyer cannot accept: 403
  await api.post(`/api/v1/orders/${order.id}/prepare`).set(bearer(seller.token)); // still pending: 409

  assert.equal(await count(seller), sellerBefore);
  assert.equal(await count(buyer), buyerBefore);
});

test('trips: the transporter hears about a request, the requester about the answer and about a cancelled trip', async () => {
  const trip = await api.post('/api/v1/trips').set(bearer(driver.token)).send({
    origin: { governorate: 'sfax' },
    destination: { governorate: 'tunis' },
    departureDate: inDays(5),
    seatsTotal: 3,
  });
  const tripId = trip.body.data.trip.id;
  const driverBefore = await count(driver);
  const buyerBefore = await count(buyer);

  const request = await api.post(`/api/v1/trips/${tripId}/requests`).set(bearer(buyer.token)).send({ kind: 'passenger', seats: 1 });
  const requestId = request.body.data.request.id;
  assert.equal(await count(driver), driverBefore + 1);
  assert.equal((await inbox(driver)).items[0].type, 'trip_request');
  assert.equal((await inbox(driver)).items[0].link, `/trip-requests/${requestId}`);

  await api.post(`/api/v1/trip-requests/${requestId}/accept`).set(bearer(driver.token));
  assert.equal(await count(buyer), buyerBefore + 1);
  assert.equal((await inbox(buyer)).items[0].type, 'trip_accepted');

  await api.post(`/api/v1/trips/${tripId}/cancel`).set(bearer(driver.token)).send({});
  assert.equal(await count(buyer), buyerBefore + 2);
  assert.equal((await inbox(buyer)).items[0].type, 'trip_cancelled');
  assert.equal(await count(driver), driverBefore + 1, 'the transporter is not notified of their own cancellation');

  const everything = JSON.stringify([await inbox(driver), await inbox(buyer)]);
  assert.ok(!everything.includes(buyerCreds.phone));
});

test('group sales and harvests: the buyer hears about an offer, the producer about the decision, the organizer about a helper', async () => {
  const demand = await api.post('/api/v1/demands').set(bearer(buyer.token)).send({
    title: 'Olives pour conserverie',
    productName: 'Olives',
    category: 'olive-products',
    quantityNeeded: { amount: 100, unit: 'kg' },
    neededBy: inDays(30),
  });
  const demandId = demand.body.data.demand.id;
  const buyerBefore = await count(buyer);
  const sellerBefore = await count(seller);

  await api.post(`/api/v1/demands/${demandId}/contributions`).set(bearer(seller.token)).send({ quantity: 40, unitPriceMillimes: 4500 });
  assert.equal(await count(buyer), buyerBefore + 1);
  const offer = (await inbox(buyer)).items[0];
  assert.equal(offer.type, 'demand_contribution');
  assert.deepEqual(offer.data, { title: 'Olives pour conserverie', event: 'offer' });

  const detail = await api.get(`/api/v1/demands/${demandId}`).set(bearer(buyer.token));
  const contributionId = detail.body.data.demand.contributions[0].id;
  await api.post(`/api/v1/demands/${demandId}/contributions/${contributionId}/accept`).set(bearer(buyer.token));
  assert.equal(await count(seller), sellerBefore + 1);
  assert.equal((await inbox(seller)).items[0].data.event, 'accepted');

  const harvest = await api.post('/api/v1/harvests').set(bearer(seller.token)).send({
    title: 'Récolte des olives',
    crop: 'olives',
    startDate: inDays(10),
    helpersNeeded: 2,
  });
  const harvestBefore = await count(seller);
  await api.post(`/api/v1/harvests/${harvest.body.data.harvest.id}/join`).set(bearer(buyer.token));
  assert.equal(await count(seller), harvestBefore + 1);
  assert.equal((await inbox(seller)).items[0].type, 'harvest_joined');
});