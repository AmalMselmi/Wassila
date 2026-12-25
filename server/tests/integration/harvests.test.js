import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { createTestContext, bearer } from '../helpers/context.js';

const ctx = await createTestContext('wassila_test_harvests');
const { api, models, registerAndVerify, loginAs, createAdmin } = ctx;
const { Harvest } = models;

const URL = '/api/v1/harvests';
const inDays = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

let organizerCreds;
let organizer;
let helper1;
let helper2;
let outsider;
let admin;

before(async () => {
  await ctx.start();
  organizerCreds = await registerAndVerify();
  organizer = await loginAs(organizerCreds);
  helper1 = await loginAs(await registerAndVerify());
  helper2 = await loginAs(await registerAndVerify());
  outsider = await loginAs(await registerAndVerify());
  admin = await createAdmin();
});
after(() => ctx.stop());

// ---------------------------------------------------------------- helpers

const harvestBody = (overrides = {}) => ({
  title: 'Récolte des olives',
  crop: 'olives',
  startDate: inDays(10),
  startTime: '08:00',
  governorate: 'sfax',
  locality: 'Sfax',
  helpersNeeded: 5,
  transportNeeded: true,
  ...overrides,
});

async function create(session = organizer, overrides) {
  const res = await api.post(URL).set(bearer(session.token)).send(harvestBody(overrides));
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data.harvest;
}

const act = (session, harvest, action) => api.post(`${URL}/${harvest.id}/${action}`).set(bearer(session.token));
const get = (session, harvest) => api.get(`${URL}/${harvest.id}`).set(bearer(session.token));
const patch = (session, harvest, body) => api.patch(`${URL}/${harvest.id}`).set(bearer(session.token)).send(body);

const startInThePast = (harvest) =>
  Harvest.collection.updateOne(
    { _id: new mongoose.Types.ObjectId(harvest.id) },
    { $set: { startsAt: new Date(Date.now() - 3_600_000) } }
  );

// ---------------------------------------------------------------- creating

test('a harvest is created with the start converted from Tunisia time, and no privileged field can be set', async () => {
  const harvest = await create(organizer, { startDate: inDays(7), startTime: '09:30' });

  assert.equal(harvest.status, 'open');
  assert.equal(harvest.startsAt, new Date(`${inDays(7)}T09:30:00+01:00`).toISOString());
  assert.equal(harvest.participantCount, 0);
  assert.equal(harvest.spotsLeft, 5);
  assert.equal(harvest.isMine, true);
  assert.equal(harvest.organizer.username, organizer.user.username);

  const defaults = await create(organizer, { startTime: undefined, governorate: undefined, helpersNeeded: undefined, transportNeeded: undefined });
  assert.equal(defaults.startsAt, new Date(`${inDays(10)}T08:00:00+01:00`).toISOString());
  assert.equal(defaults.governorate, 'sfax', 'defaults to the organizer’s region');
  assert.equal(defaults.helpersNeeded, 0);
  assert.equal(defaults.transportNeeded, false);

  const bad = [
    ['past date', { startDate: inDays(-1) }],
    ['date too far', { startDate: inDays(800) }],
    ['impossible date', { startDate: '2027-13-45' }],
    ['bad time', { startTime: '25:00' }],
    ['too many helpers', { helpersNeeded: 201 }],
    ['negative helpers', { helpersNeeded: -1 }],
    ['decimal helpers', { helpersNeeded: 2.5 }],
    ['participants injected', { participants: [{ user: outsider.user.id }] }],
    ['organizer injected', { organizer: outsider.user.id }],
    ['status injected', { status: 'completed' }],
    ['startsAt injected', { startsAt: new Date().toISOString() }],
    ['unknown field', { isFeatured: true }],
    ['operator as title', { title: { $ne: null } }],
    ['negative quantity', { expectedQuantity: { amount: -1, unit: 'kg' } }],
  ];
  for (const [label, overrides] of bad) {
    const res = await api.post(URL).set(bearer(organizer.token)).send(harvestBody(overrides));
    assert.equal(res.status, 400, label);
  }
});

test('only signed-in members and transporters can use harvests', async () => {
  const harvest = await create();
  assert.equal((await api.get(URL)).status, 401);
  assert.equal((await api.post(URL).send(harvestBody())).status, 401);
  assert.equal((await api.get(URL).set(bearer(admin.token))).status, 403);
  assert.equal((await api.post(URL).set(bearer(admin.token)).send(harvestBody())).status, 403);
  assert.equal((await get(admin, harvest)).status, 403);
  assert.equal((await act(admin, harvest, 'join')).status, 403);
});

// ---------------------------------------------------------------- lists

test('scopes, filters and query validation', async () => {
  const mine = await create(organizer, { title: 'Ma récolte', governorate: 'tozeur', transportNeeded: false });
  const theirs = await create(helper1, { title: 'Leur récolte', governorate: 'sousse', transportNeeded: true });
  const past = await create(helper1, { title: 'Déjà commencée' });
  await startInThePast(past);
  await act(organizer, theirs, 'join');

  const ids = async (session, query) =>
    (await api.get(`${URL}${query}`).set(bearer(session.token))).body.data.items.map((item) => item.id);

  const open = await ids(organizer, '?scope=open');
  assert.ok(open.includes(theirs.id));
  assert.ok(!open.includes(mine.id), 'not my own');
  assert.ok(!open.includes(past.id), 'not already started');

  assert.ok((await ids(organizer, '?scope=mine')).includes(mine.id));
  assert.deepEqual((await ids(organizer, '?scope=joined')).filter((id) => id === theirs.id), [theirs.id]);
  assert.ok(!(await ids(outsider, '?scope=joined')).includes(theirs.id));

  assert.deepEqual(await ids(organizer, '?scope=open&governorate=sousse&transport=true'), [theirs.id]);
  assert.ok(!(await ids(helper2, '?scope=open&transport=true')).includes(mine.id), 'no transport needed there');

  for (const query of ['?scope=all', '?limit=1000', '?unknown=1', '?transport=false', '?governorate[$ne]=sfax']) {
    assert.equal((await api.get(`${URL}${query}`).set(bearer(organizer.token))).status, 400, query);
  }
  assert.equal((await get(organizer, { id: 'not-an-id' })).status, 400);
  assert.equal((await get(organizer, { id: new mongoose.Types.ObjectId().toString() })).status, 404);
});

// ---------------------------------------------------------------- joining

test('joining and leaving follow the rules, and each refusal has its own message', async () => {
  const harvest = await create(organizer, { helpersNeeded: 2 });

  const own = await act(organizer, harvest, 'join');
  assert.equal(own.status, 400);
  assert.equal(own.body.error.code, 'OWN_HARVEST');

  assert.equal((await act(helper1, harvest, 'leave')).body.error.code, 'NOT_JOINED');

  const joined = await act(helper1, harvest, 'join');
  assert.equal(joined.status, 200);
  assert.equal(joined.body.data.harvest.joined, true);
  assert.equal(joined.body.data.harvest.participantCount, 1);
  assert.equal(joined.body.data.harvest.spotsLeft, 1);

  const twice = await act(helper1, harvest, 'join');
  assert.equal(twice.status, 409);
  assert.equal(twice.body.error.code, 'ALREADY_JOINED');

  assert.equal((await act(helper2, harvest, 'join')).status, 200);
  const full = await act(outsider, harvest, 'join');
  assert.equal(full.status, 409);
  assert.equal(full.body.error.code, 'HARVEST_FULL');

  assert.equal((await act(helper1, harvest, 'leave')).status, 200);
  assert.equal((await act(outsider, harvest, 'join')).status, 200, 'the freed place can be taken');

  const noHelpers = await create(organizer, { helpersNeeded: 0 });
  assert.equal((await act(helper1, noHelpers, 'join')).body.error.code, 'HARVEST_FULL');
});

test('two people racing for the last place: exactly one gets it', async () => {
  const harvest = await create(organizer, { helpersNeeded: 1 });

  const results = await Promise.all([act(helper1, harvest, 'join'), act(helper2, harvest, 'join')]);

  assert.deepEqual(results.map((res) => res.status).sort(), [200, 409]);
  assert.equal(results.find((res) => res.status === 409).body.error.code, 'HARVEST_FULL');
  assert.equal((await Harvest.findById(harvest.id)).participants.length, 1);
});

test('nobody can join a harvest that is cancelled, completed or already started', async () => {
  const cancelled = await create();
  await act(organizer, cancelled, 'cancel');
  const started = await create();
  await startInThePast(started);

  for (const harvest of [cancelled, started]) {
    const res = await act(helper1, harvest, 'join');
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'HARVEST_CLOSED');
  }
});

// ---------------------------------------------------------------- privacy

test('only the organizer sees who joined, and nobody sees phone numbers', async () => {
  const helperCreds = await registerAndVerify();
  const helper = await loginAs(helperCreds);
  const harvest = await create();
  await act(helper, harvest, 'join');

  const asOrganizer = (await get(organizer, harvest)).body.data.harvest;
  assert.deepEqual(asOrganizer.participants.map((entry) => entry.username), [helper.user.username]);

  const asHelper = (await get(helper, harvest)).body.data.harvest;
  const asOutsider = (await get(outsider, harvest)).body.data.harvest;
  assert.equal(asHelper.participants, undefined);
  assert.equal(asHelper.participantCount, 1);
  assert.equal(asOutsider.participants, undefined);
  assert.equal(asOutsider.joined, false);

  const everything = JSON.stringify([asOrganizer, asHelper, asOutsider]);
  assert.ok(!everything.includes(helperCreds.phone) && !everything.includes(organizerCreds.phone));
});

// ---------------------------------------------------------------- organizer-only actions

test('only the organizer can edit, cancel or complete (others get 404), and protected fields cannot be changed', async () => {
  const harvest = await create();

  for (const session of [helper1, outsider]) {
    assert.equal((await patch(session, harvest, { title: 'Hacked' })).status, 404);
    assert.equal((await act(session, harvest, 'cancel')).status, 404);
    assert.equal((await act(session, harvest, 'complete')).status, 404);
  }
  assert.equal((await patch(admin, harvest, { title: 'Hacked' })).status, 403);
  assert.equal((await api.patch(`${URL}/${harvest.id}`).send({ title: 'x' })).status, 401);
  assert.equal((await Harvest.findById(harvest.id)).title, 'Récolte des olives');

  for (const body of [{ organizer: helper1.user.id }, { participants: [] }, { status: 'completed' }, { startsAt: new Date().toISOString() }, {}]) {
    assert.equal((await patch(organizer, harvest, body)).status, 400, JSON.stringify(body));
  }

  const edited = await patch(organizer, harvest, { title: 'Nouveau titre', startDate: inDays(12), startTime: '07:00' });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.data.harvest.title, 'Nouveau titre');
  assert.equal(edited.body.data.harvest.startsAt, new Date(`${inDays(12)}T07:00:00+01:00`).toISOString());

  assert.equal((await patch(organizer, harvest, { startTime: '09:00' })).status, 400, 'a time needs a date');
  assert.equal((await patch(organizer, harvest, { startDate: inDays(-2) })).status, 400, 'no past date');
});

test('the number of helpers cannot drop below those who already joined, and closed harvests cannot be edited', async () => {
  const harvest = await create(organizer, { helpersNeeded: 3 });
  await act(helper1, harvest, 'join');
  await act(helper2, harvest, 'join');

  const tooLow = await patch(organizer, harvest, { helpersNeeded: 1 });
  assert.equal(tooLow.status, 409);
  assert.equal(tooLow.body.error.code, 'HELPERS_BELOW_PARTICIPANTS');
  assert.equal((await patch(organizer, harvest, { helpersNeeded: 2 })).status, 200);

  await act(organizer, harvest, 'cancel');
  const closed = await patch(organizer, harvest, { title: 'Trop tard' });
  assert.equal(closed.status, 409);
  assert.equal(closed.body.error.code, 'HARVEST_CLOSED');
});

test('cancelling and completing: allowed once, in the right order', async () => {
  const harvest = await create();

  const notStarted = await act(organizer, harvest, 'complete');
  assert.equal(notStarted.status, 409);
  assert.equal(notStarted.body.error.code, 'HARVEST_NOT_STARTED');

  const cancelled = await act(organizer, harvest, 'cancel');
  assert.equal(cancelled.body.data.harvest.status, 'cancelled');
  assert.equal((await act(organizer, harvest, 'cancel')).status, 409);
  assert.equal((await act(organizer, harvest, 'complete')).status, 409);

  const second = await create();
  await startInThePast(second);
  const completed = await act(organizer, second, 'complete');
  assert.equal(completed.status, 200);
  assert.equal(completed.body.data.harvest.status, 'completed');
  assert.equal((await act(organizer, second, 'cancel')).status, 409);
  assert.equal((await act(helper1, second, 'join')).status, 409);
});