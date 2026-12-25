import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { createTestContext, bearer } from '../helpers/context.js';

const ctx = await createTestContext('wassila_test_demands');
const { api, models, registerAndVerify, loginAs, createAdmin } = ctx;
const { Demand, DemandContribution } = models;

const URL = '/api/v1/demands';

let buyerCreds;
let producerCreds;
let buyer;
let producer;
let producer2;
let outsider;
let admin;

before(async () => {
  await ctx.start();
  buyerCreds = await registerAndVerify();
  buyer = await loginAs(buyerCreds);
  producerCreds = await registerAndVerify();
  producer = await loginAs(producerCreds);
  producer2 = await loginAs(await registerAndVerify());
  outsider = await loginAs(await registerAndVerify());
  admin = await createAdmin();
});
after(() => ctx.stop());

// ---------------------------------------------------------------- helpers

const inDays = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

const demandBody = (overrides = {}) => ({
  title: 'Olives pour conserverie',
  productName: 'Olives de table',
  category: 'olive-products',
  quantityNeeded: { amount: 100, unit: 'kg' },
  maxUnitPriceMillimes: 5000,
  neededBy: inDays(30),
  ...overrides,
});

async function newDemand(overrides, session = buyer) {
  const res = await api.post(URL).set(bearer(session.token)).send(demandBody(overrides));
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data.demand;
}

const offer = (session, demand, body = {}) =>
  api.post(`${URL}/${demand.id}/contributions`).set(bearer(session.token)).send({ quantity: 40, unitPriceMillimes: 4500, ...body });

async function offered(session, demand, body) {
  const res = await offer(session, demand, body);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.data.demand;
}

const contributionIdFor = async (demand, session) =>
  String((await DemandContribution.findOne({ demand: demand.id, producer: session.user.id }))._id);

const decide = (session, demand, contributionId, action) =>
  api.post(`${URL}/${demand.id}/contributions/${contributionId}/${action}`).set(bearer(session.token));

const get = (session, demand) => api.get(`${URL}/${demand.id}`).set(bearer(session.token));

// ---------------------------------------------------------------- creating

test('a need is created with defaults taken from the account, and no privileged field can be set', async () => {
  const demand = await newDemand();
  assert.equal(demand.status, 'open');
  assert.equal(demand.quantityCommitted, 0);
  assert.equal(demand.remaining, 100);
  assert.equal(demand.isMine, true);
  assert.equal(demand.governorate, 'sfax');
  assert.equal(demand.buyer.username, buyer.user.username);

  const bad = [
    ['committed quantity', { quantityCommitted: 100 }],
    ['status', { status: 'fulfilled' }],
    ['buyer', { buyer: outsider.user.id }],
    ['unknown field', { isFeatured: true }],
    ['past date', { neededBy: inDays(-1) }],
    ['far date', { neededBy: inDays(800) }],
    ['not a date', { neededBy: 'tomorrow' }],
    ['negative quantity', { quantityNeeded: { amount: -5, unit: 'kg' } }],
    ['unknown category', { category: 'weapons' }],
    ['operator as title', { title: { $ne: null } }],
  ];
  for (const [label, overrides] of bad) {
    const res = await api.post(URL).set(bearer(buyer.token)).send(demandBody(overrides));
    assert.equal(res.status, 400, label);
  }
});

test('only signed-in members and transporters can use group sales', async () => {
  const demand = await newDemand();
  assert.equal((await api.get(URL)).status, 401);
  assert.equal((await api.post(URL).send(demandBody())).status, 401);
  assert.equal((await api.get(URL).set(bearer(admin.token))).status, 403);
  assert.equal((await api.post(URL).set(bearer(admin.token)).send(demandBody())).status, 403);
  assert.equal((await get(admin, demand)).status, 403);
});

// ---------------------------------------------------------------- visibility

test('open needs are listed for other members, my own are in "mine", and bad queries are refused', async () => {
  const demand = await newDemand({ title: 'Visible besoin' });

  const forOthers = await api.get(`${URL}?scope=open`).set(bearer(producer.token));
  assert.ok(forOthers.body.data.items.some((entry) => entry.id === demand.id));
  const ownOpen = await api.get(`${URL}?scope=open`).set(bearer(buyer.token));
  assert.ok(!ownOpen.body.data.items.some((entry) => entry.id === demand.id), 'not in my own open list');
  const mine = await api.get(`${URL}?scope=mine`).set(bearer(buyer.token));
  assert.ok(mine.body.data.items.some((entry) => entry.id === demand.id));
  const notMine = await api.get(`${URL}?scope=mine`).set(bearer(producer.token));
  assert.ok(!notMine.body.data.items.some((entry) => entry.id === demand.id));

  for (const query of ['?scope=all', '?limit=1000', '?unknown=1', '?category[$ne]=dates']) {
    assert.equal((await api.get(`${URL}${query}`).set(bearer(buyer.token))).status, 400, query);
  }
  assert.equal((await get(producer, { id: 'not-an-id' })).status, 400);
  assert.equal((await get(producer, { id: new mongoose.Types.ObjectId().toString() })).status, 404);
});

// ---------------------------------------------------------------- offers

test('offer rules: own need, remaining quantity, maximum price, one offer per producer that can be updated', async () => {
  const demand = await newDemand();

  const own = await offer(buyer, demand);
  assert.equal(own.status, 400);
  assert.equal(own.body.error.code, 'OWN_DEMAND');

  const tooMuch = await offer(producer, demand, { quantity: 101 });
  assert.equal(tooMuch.status, 409);
  assert.equal(tooMuch.body.error.code, 'EXCEEDS_REMAINING');

  const tooPricey = await offer(producer, demand, { unitPriceMillimes: 5001 });
  assert.equal(tooPricey.status, 400);
  assert.equal(tooPricey.body.error.code, 'PRICE_TOO_HIGH');

  for (const body of [{ quantity: -1 }, { quantity: '5' }, { unitPriceMillimes: 10.5 }, { status: 'accepted' }, { producer: outsider.user.id }]) {
    assert.equal((await offer(producer, demand, body)).status, 400, JSON.stringify(body));
  }

  await offered(producer, demand, { quantity: 40 });
  const updated = await offered(producer, demand, { quantity: 50, unitPriceMillimes: 4000, note: 'Meilleur prix' });
  assert.equal(updated.myContribution.quantity, 50);
  assert.equal(await DemandContribution.countDocuments({ demand: demand.id }), 1, 'still one offer');
});

test('offers are private: the buyer sees all of them, a producer sees only their own, nobody gets phone numbers yet', async () => {
  const demand = await newDemand();
  await offered(producer, demand, { quantity: 30 });
  await offered(producer2, demand, { quantity: 20 });

  const asBuyer = (await get(buyer, demand)).body.data.demand;
  assert.equal(asBuyer.contributions.length, 2);
  assert.ok(asBuyer.contributions.every((entry) => entry.producer.username));

  const asProducer = (await get(producer, demand)).body.data.demand;
  assert.equal(asProducer.contributions, undefined);
  assert.equal(asProducer.myContribution.quantity, 30);

  const everything = JSON.stringify([asBuyer, asProducer]);
  assert.ok(!everything.includes(producerCreds.phone) && !everything.includes(buyerCreds.phone), 'no phone before acceptance');
});

// ---------------------------------------------------------------- deciding offers

test('accepting commits the quantity, shares phone numbers with the producer concerned only, and fulfils the need', async () => {
  const demand = await newDemand({ quantityNeeded: { amount: 100, unit: 'kg' } });
  await offered(producer, demand, { quantity: 60 });
  await offered(producer2, demand, { quantity: 40 });
  const firstId = await contributionIdFor(demand, producer);
  const secondId = await contributionIdFor(demand, producer2);

  assert.equal((await decide(producer, demand, firstId, 'accept')).status, 404, 'a producer cannot accept');
  assert.equal((await decide(outsider, demand, firstId, 'accept')).status, 404);

  const afterFirst = (await decide(buyer, demand, firstId, 'accept')).body.data.demand;
  assert.equal(afterFirst.quantityCommitted, 60);
  assert.equal(afterFirst.remaining, 40);
  assert.equal(afterFirst.status, 'open');

  const accepted = afterFirst.contributions.find((entry) => entry.id === firstId);
  const pending = afterFirst.contributions.find((entry) => entry.id === secondId);
  assert.equal(accepted.producer.phone, `+216${producerCreds.phone}`);
  assert.equal(pending.producer.phone, undefined, 'only accepted offers share the phone');

  const forProducer = (await get(producer, demand)).body.data.demand;
  assert.equal(forProducer.buyer.phone, `+216${buyerCreds.phone}`);
  const forOther = (await get(producer2, demand)).body.data.demand;
  assert.equal(forOther.buyer.phone, undefined, 'a pending producer does not get the buyer’s phone');

  assert.equal((await decide(buyer, demand, firstId, 'accept')).status, 409, 'cannot accept twice');

  const fulfilled = (await decide(buyer, demand, secondId, 'accept')).body.data.demand;
  assert.equal(fulfilled.status, 'fulfilled');
  assert.equal(fulfilled.remaining, 0);
  const late = await offer(outsider, demand, { quantity: 1 });
  assert.equal(late.status, 409);
  assert.equal(late.body.error.code, 'DEMAND_CLOSED');
});

test('two accepts racing for the same remaining quantity: exactly one wins and the total never exceeds the need', async () => {
  const demand = await newDemand({ quantityNeeded: { amount: 100, unit: 'kg' } });
  await offered(producer, demand, { quantity: 60 });
  await offered(producer2, demand, { quantity: 60 });
  const ids = [await contributionIdFor(demand, producer), await contributionIdFor(demand, producer2)];

  const results = await Promise.all(ids.map((id) => decide(buyer, demand, id, 'accept')));

  assert.deepEqual(results.map((res) => res.status).sort(), [200, 409]);
  assert.equal(results.find((res) => res.status === 409).body.error.code, 'EXCEEDS_REMAINING');
  assert.equal((await Demand.findById(demand.id)).quantityCommitted, 60);
  assert.equal(await DemandContribution.countDocuments({ demand: demand.id, status: 'accepted' }), 1);
  assert.equal(await DemandContribution.countDocuments({ demand: demand.id, status: 'offered' }), 1, 'the loser is unchanged');
});

test('rejecting and withdrawing: final decisions stay final, and withdrawn offers can be made again', async () => {
  const demand = await newDemand();
  await offered(producer, demand);
  const id = await contributionIdFor(demand, producer);

  const withdrawn = (await decide(producer, demand, id, 'withdraw')).body.data.demand;
  assert.equal(withdrawn.myContribution.status, 'withdrawn');
  assert.equal((await decide(buyer, demand, id, 'accept')).status, 409, 'a withdrawn offer cannot be accepted');
  assert.equal((await get(buyer, demand)).body.data.demand.contributions.length, 0, 'hidden from the buyer');
  assert.equal((await offer(producer, demand, { quantity: 10 })).status, 200, 'can offer again');
  assert.equal((await DemandContribution.findById(id)).status, 'offered');

  assert.equal((await decide(producer2, demand, id, 'withdraw')).status, 404, 'not someone else’s offer');
  assert.equal((await decide(producer, demand, id, 'reject')).status, 404, 'a producer cannot reject');
  assert.equal((await decide(buyer, demand, id, 'reject')).status, 200);
  assert.equal((await decide(buyer, demand, id, 'reject')).status, 409, 'already decided');
  assert.equal((await decide(producer, demand, id, 'withdraw')).status, 409, 'a rejected offer cannot be withdrawn');

  const final = await offer(producer, demand, { quantity: 5 });
  assert.equal(final.status, 409);
  assert.equal(final.body.error.code, 'CONTRIBUTION_FINAL');
});

test('an offer id from another need cannot be used under this need (IDOR)', async () => {
  const mine = await newDemand();
  const theirs = await newDemand({}, outsider);
  await offered(producer, theirs);
  const foreignId = await contributionIdFor(theirs, producer);

  assert.equal((await decide(buyer, mine, foreignId, 'accept')).status, 404);
  assert.equal((await decide(buyer, mine, foreignId, 'reject')).status, 404);
  assert.equal((await DemandContribution.findById(foreignId)).status, 'offered');
});

// ---------------------------------------------------------------- closing and expiry

test('the buyer can close a need; others cannot; closed needs refuse offers and hide from outsiders', async () => {
  const demand = await newDemand();
  await offered(producer, demand);

  assert.equal((await api.post(`${URL}/${demand.id}/close`).set(bearer(producer.token))).status, 404);
  const closed = await api.post(`${URL}/${demand.id}/close`).set(bearer(buyer.token));
  assert.equal(closed.status, 200);
  assert.equal(closed.body.data.demand.status, 'closed');
  assert.equal((await api.post(`${URL}/${demand.id}/close`).set(bearer(buyer.token))).status, 409);

  assert.equal((await offer(producer2, demand)).status, 409);
  assert.equal((await get(outsider, demand)).status, 404, 'hidden from members who took no part');
  assert.equal((await get(producer, demand)).status, 200, 'visible to the producer who made an offer');
  assert.equal((await get(buyer, demand)).status, 200);
  const list = await api.get(`${URL}?scope=open`).set(bearer(outsider.token));
  assert.ok(!list.body.data.items.some((entry) => entry.id === demand.id));
});

test('a need past its date is expired: hidden from the open list, and no offer or acceptance is possible', async () => {
  const demand = await newDemand();
  await offered(producer, demand);
  const id = await contributionIdFor(demand, producer);
  await Demand.collection.updateOne(
    { _id: new mongoose.Types.ObjectId(demand.id) },
    { $set: { neededBy: new Date(Date.now() - 1000) } }
  );

  assert.equal((await get(buyer, demand)).body.data.demand.status, 'expired');
  const list = await api.get(`${URL}?scope=open`).set(bearer(outsider.token));
  assert.ok(!list.body.data.items.some((entry) => entry.id === demand.id));

  const late = await offer(producer2, demand);
  assert.equal(late.status, 409);
  assert.equal(late.body.error.code, 'DEMAND_CLOSED');
  assert.equal((await decide(buyer, demand, id, 'accept')).status, 409);
  assert.equal((await Demand.findById(demand.id)).quantityCommitted, 0);
});