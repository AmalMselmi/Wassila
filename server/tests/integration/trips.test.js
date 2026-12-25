import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { createTestContext, bearer } from '../helpers/context.js';

const ctx = await createTestContext('wassila_test_trips');
const { api, models, registerAndVerify, loginAs, createAdmin } = ctx;
const { Trip, TripRequest, TripConfirmation, Rating } = models;

const TRIPS = '/api/v1/trips';
const REQUESTS = '/api/v1/trip-requests';
const PLATE = '123 TUN 4567';
const inDays = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

let driverCreds;
let driver;
let maleDriver;
let womanCreds;
let woman;
let woman2;
let man;
let admin;

before(async () => {
  await ctx.start();
  driverCreds = await registerAndVerify({ role: 'transporter', gender: 'female' });
  driver = await loginAs(driverCreds);
  maleDriver = await loginAs(await registerAndVerify({ role: 'transporter', gender: 'male' }));
  womanCreds = await registerAndVerify({ gender: 'female' });
  woman = await loginAs(womanCreds);
  woman2 = await loginAs(await registerAndVerify({ gender: 'female' }));
  man = await loginAs(await registerAndVerify({ gender: 'male' }));
  admin = await createAdmin();

  const profile = await api
    .patch('/api/v1/users/me')
    .set(bearer(driver.token))
    .send({ transporterProfile: { vehicleType: 'car', vehicleModel: 'Kangoo', plateNumber: PLATE } });
  assert.equal(profile.status, 200);
});
after(() => ctx.stop());

// ---------------------------------------------------------------- helpers

const tripBody = (overrides = {}) => ({
  origin: { governorate: 'sfax', locality: 'Sfax' },
  destination: { governorate: 'tunis' },
  departureDate: inDays(5),
  departureTime: '09:00',
  seatsTotal: 3,
  pricePerSeatMillimes: 20000,
  cargoCapacityKg: 500,
  cargoPricePerKgMillimes: 100,
  ...overrides,
});

async function newTrip(session = driver, overrides) {
  const res = await api.post(TRIPS).set(bearer(session.token)).send(tripBody(overrides));
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data.trip;
}

const requestOn = (session, trip, body = { kind: 'passenger', seats: 1 }) =>
  api.post(`${TRIPS}/${trip.id}/requests`).set(bearer(session.token)).send(body);

async function requested(session, trip, body) {
  const res = await requestOn(session, trip, body);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data.request;
}

const act = (session, request, action, body) => {
  const call = api.post(`${REQUESTS}/${request.id}/${action}`).set(bearer(session.token));
  return body === undefined ? call : call.send(body);
};
const tripAct = (session, trip, action, body) => {
  const call = api.post(`${TRIPS}/${trip.id}/${action}`).set(bearer(session.token));
  return body === undefined ? call : call.send(body);
};
const getRequest = async (session, request) =>
  (await api.get(`${REQUESTS}/${request.id}`).set(bearer(session.token))).body.data.request;

const seatsOf = async (trip) => (await Trip.findById(trip.id)).seatsAvailable;
const departIn = (trip, minutes) =>
  Trip.collection.updateOne(
    { _id: new mongoose.Types.ObjectId(trip.id) },
    { $set: { departureAt: new Date(Date.now() + minutes * 60_000) } }
  );

// ---------------------------------------------------------------- publishing

test('a transporter publishes a trip; capacity and status are set by the server, and no plate is exposed', async () => {
  const trip = await newTrip();

  assert.equal(trip.status, 'scheduled');
  assert.equal(trip.seatsAvailable, 3);
  assert.equal(trip.cargoAvailableKg, 500);
  assert.equal(trip.departureAt, new Date(`${inDays(5)}T09:00:00+01:00`).toISOString());
  assert.equal(trip.isMine, true);
  assert.equal(trip.transporter.username, driver.user.username);
  assert.ok(!JSON.stringify(trip).includes(PLATE));

  const bad = [
    ['past date', { departureDate: inDays(-1) }],
    ['impossible date', { departureDate: '2027-13-45' }],
    ['seatsAvailable injected', { seatsAvailable: 99 }],
    ['status injected', { status: 'completed' }],
    ['transporter injected', { transporter: woman.user.id }],
    ['unknown field', { isFeatured: true }],
    ['negative price', { pricePerSeatMillimes: -1 }],
    ['decimal price', { pricePerSeatMillimes: 10.5 }],
    ['too many seats', { seatsTotal: 61 }],
    ['no capacity at all', { seatsTotal: 0, cargoCapacityKg: 0 }],
    ['operator in notes', { notes: { $ne: null } }],
  ];
  for (const [label, overrides] of bad) {
    const res = await api.post(TRIPS).set(bearer(driver.token)).send(tripBody(overrides));
    assert.equal(res.status, 400, label);
  }
  const unknownHarvest = await api.post(TRIPS).set(bearer(driver.token)).send(tripBody({ harvestId: new mongoose.Types.ObjectId().toString() }));
  assert.equal(unknownHarvest.body.error.code, 'INVALID_HARVEST');
});

test('only transporters publish trips, and women-only trips only by transporters who declared being women', async () => {
  assert.equal((await api.post(TRIPS).send(tripBody())).status, 401);
  assert.equal((await api.post(TRIPS).set(bearer(woman.token)).send(tripBody())).status, 403, 'a member');
  assert.equal((await api.post(TRIPS).set(bearer(admin.token)).send(tripBody())).status, 403);

  const refused = await api.post(TRIPS).set(bearer(maleDriver.token)).send(tripBody({ womenOnly: true }));
  assert.equal(refused.status, 403);
  assert.equal(refused.body.error.code, 'WOMEN_ONLY_NOT_ALLOWED');

  const trip = await newTrip(driver, { womenOnly: true });
  assert.equal(trip.womenOnly, true);
});

test('editing: only the owner, only a few fields, only while scheduled', async () => {
  const trip = await newTrip();
  const edit = (session, body) => api.patch(`${TRIPS}/${trip.id}`).set(bearer(session.token)).send(body);

  assert.equal((await edit(maleDriver, { notes: 'Hacked' })).status, 404);
  assert.equal((await edit(woman, { notes: 'Hacked' })).status, 403);
  for (const body of [{ seatsTotal: 50 }, { seatsAvailable: 50 }, { status: 'completed' }, { departureDate: inDays(9) }, {}]) {
    assert.equal((await edit(driver, body)).status, 400, JSON.stringify(body));
  }

  const ok = await edit(driver, { notes: 'Départ ponctuel', pricePerSeatMillimes: 15000 });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.trip.pricePerSeatMillimes, 15000);

  await tripAct(driver, trip, 'cancel');
  assert.equal((await edit(driver, { notes: 'Trop tard' })).status, 409);
});

// ---------------------------------------------------------------- browsing

test('open trips show other transporters’ upcoming trips, with filters and validated queries', async () => {
  const mine = await newTrip(driver, { destination: { governorate: 'gabes' } });
  const theirs = await newTrip(maleDriver, { destination: { governorate: 'sousse' }, seatsTotal: 0 });

  const ids = async (session, query) =>
    (await api.get(`${TRIPS}${query}`).set(bearer(session.token))).body.data.items.map((item) => item.id);

  assert.ok((await ids(woman, '?scope=open')).includes(mine.id));
  assert.ok(!(await ids(driver, '?scope=open')).includes(mine.id), 'not my own in the open list');
  assert.ok((await ids(driver, '?scope=mine')).includes(mine.id));
  assert.deepEqual(await ids(woman, '?destination=sousse'), [theirs.id]);
  assert.ok(!(await ids(woman, '?destination=sousse&kind=passenger')).includes(theirs.id), 'it has no seats');
  assert.ok((await ids(woman, '?destination=sousse&kind=cargo')).includes(theirs.id));

  for (const query of ['?scope=all', '?limit=1000', '?unknown=1', '?origin[$ne]=sfax', '?kind=boat']) {
    assert.equal((await api.get(`${TRIPS}${query}`).set(bearer(woman.token))).status, 400, query);
  }
  assert.equal((await api.get(TRIPS)).status, 401);
  assert.equal((await api.get(`${TRIPS}/not-an-id`).set(bearer(woman.token))).status, 400);
});

// ---------------------------------------------------------------- requests

test('request rules: own trip, capacity, kind-specific data, women-only seats, one open request each', async () => {
  const trip = await newTrip();
  const womenTrip = await newTrip(driver, { womenOnly: true });

  assert.equal((await requestOn(driver, trip)).body.error.code, 'OWN_TRIP');
  assert.equal((await requestOn(woman, trip, { kind: 'passenger', seats: 4 })).body.error.code, 'NOT_ENOUGH_CAPACITY');
  assert.equal((await requestOn(woman, trip, { kind: 'cargo', cargoKg: 501 })).body.error.code, 'NOT_ENOUGH_CAPACITY');

  const bad = [
    { kind: 'passenger' },
    { kind: 'passenger', seats: 0 },
    { kind: 'passenger', seats: 1, cargoKg: 10 },
    { kind: 'cargo', seats: 1 },
    { kind: 'cargo', cargoKg: -5 },
    { kind: 'boat', seats: 1 },
    { kind: 'passenger', seats: 1, status: 'accepted' },
    { kind: 'passenger', seats: 1, requester: man.user.id },
  ];
  for (const body of bad) assert.equal((await requestOn(woman, trip, body)).status, 400, JSON.stringify(body));

  const refused = await requestOn(man, womenTrip);
  assert.equal(refused.status, 403);
  assert.equal(refused.body.error.code, 'WOMEN_ONLY');
  assert.equal((await requestOn(man, womenTrip, { kind: 'cargo', cargoKg: 20 })).status, 201, 'cargo does not ride');
  assert.equal((await requestOn(woman, womenTrip)).status, 201);

  assert.equal((await requestOn(woman, trip)).status, 201);
  const duplicate = await requestOn(woman, trip);
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, 'REQUEST_EXISTS');
  assert.equal((await requestOn(woman, trip, { kind: 'cargo', cargoKg: 20 })).status, 201, 'another kind is separate');

  assert.equal((await requestOn(admin, trip)).status, 403);
  assert.equal((await api.post(`${TRIPS}/${trip.id}/requests`).send({ kind: 'passenger', seats: 1 })).status, 401);
});

test('accepting reserves the seats, and phone numbers and the plate are revealed only after acceptance', async () => {
  const trip = await newTrip();
  const request = await requested(woman, trip, { kind: 'passenger', seats: 2 });
  const passengerPhone = `+216${womanCreds.phone}`;
  const driverPhone = `+216${driverCreds.phone}`;

  const before = JSON.stringify([await getRequest(woman, request), await getRequest(driver, request)]);
  assert.ok(!before.includes(passengerPhone) && !before.includes(driverPhone) && !before.includes(PLATE));
  const inList = await api.get(`${REQUESTS}?as=transporter`).set(bearer(driver.token));
  assert.ok(!JSON.stringify(inList.body).includes(passengerPhone), 'lists never contain phone numbers');

  assert.equal((await act(woman, request, 'accept')).status, 403, 'the passenger cannot accept');
  assert.equal((await act(woman2, request, 'accept')).status, 404, 'an outsider sees nothing');
  assert.equal((await act(admin, request, 'accept')).status, 403);
  assert.equal(await seatsOf(trip), 3);

  const accepted = (await act(driver, request, 'accept')).body.data.request;
  assert.equal(accepted.status, 'accepted');
  assert.equal(await seatsOf(trip), 1);

  const asPassenger = await getRequest(woman, request);
  assert.equal(asPassenger.counterpart.phone, driverPhone);
  assert.equal(asPassenger.vehicle.plateNumber, PLATE);
  const asDriver = await getRequest(driver, request);
  assert.equal(asDriver.counterpart.phone, passengerPhone);
  assert.equal(asDriver.vehicle, undefined, 'the driver does not need their own plate echoed');
  assert.ok(!JSON.stringify(asPassenger).includes(passengerPhone), 'nobody gets their own number echoed');

  assert.equal((await act(driver, request, 'accept')).status, 409, 'cannot accept twice');
  assert.equal(await seatsOf(trip), 1);
  assert.equal((await api.get(`${REQUESTS}/${request.id}`).set(bearer(woman2.token))).status, 404);
  assert.equal((await api.get(`${REQUESTS}/not-an-id`).set(bearer(woman.token))).status, 400);
});

test('two requests racing for the last seat: exactly one is accepted and no seat is oversold', async () => {
  const trip = await newTrip(driver, { seatsTotal: 1 });
  const first = await requested(woman, trip);
  const second = await requested(woman2, trip);

  const results = await Promise.all([act(driver, first, 'accept'), act(driver, second, 'accept')]);

  assert.deepEqual(results.map((res) => res.status).sort(), [200, 409]);
  assert.equal(results.find((res) => res.status === 409).body.error.code, 'NOT_ENOUGH_CAPACITY');
  assert.equal(await seatsOf(trip), 0);
  assert.equal(await TripRequest.countDocuments({ trip: trip.id, status: 'accepted' }), 1);
  assert.equal(await TripRequest.countDocuments({ trip: trip.id, status: 'pending' }), 1, 'the loser is unchanged');
});

test('refusing and cancelling: capacity comes back, and a request can be made again afterwards', async () => {
  const trip = await newTrip();

  const refusedOne = await requested(woman, trip);
  assert.equal((await act(woman, refusedOne, 'refuse')).status, 403);
  const refused = await act(driver, refusedOne, 'refuse', { reason: 'Complet' });
  assert.equal(refused.body.data.request.status, 'refused');
  assert.equal(refused.body.data.request.refusalReason, 'Complet');
  assert.equal((await act(driver, refusedOne, 'accept')).status, 409, 'a refused request is final');
  assert.equal((await requestOn(woman, trip)).status, 201, 'a new request is possible after a refusal');

  const pending = await requested(woman2, trip, { kind: 'passenger', seats: 2 });
  assert.equal((await act(driver, pending, 'cancel')).status, 409, 'the transporter refuses, not cancels, a pending request');
  assert.equal((await act(man, pending, 'cancel')).status, 404);
  await act(driver, pending, 'accept');
  assert.equal(await seatsOf(trip), 1);

  assert.equal((await act(woman2, pending, 'cancel')).body.data.request.status, 'cancelled');
  assert.equal(await seatsOf(trip), 3, 'the seats are back');
  assert.equal((await act(woman2, pending, 'cancel')).status, 409);
  assert.equal(await seatsOf(trip), 3, 'restored only once');

  const cargo = await requested(man, trip, { kind: 'cargo', cargoKg: 100 });
  await act(driver, cargo, 'accept');
  assert.equal((await Trip.findById(trip.id)).cargoAvailableKg, 400);
  assert.equal((await act(driver, cargo, 'cancel')).status, 200, 'the transporter can cancel an accepted request');
  assert.equal((await Trip.findById(trip.id)).cargoAvailableKg, 500);
});

test('cancelling a trip cancels its requests, closes it to new ones, and only its transporter can do it', async () => {
  const trip = await newTrip();
  const pending = await requested(woman, trip);
  const accepted = await requested(woman2, trip);
  await act(driver, accepted, 'accept');

  assert.equal((await tripAct(maleDriver, trip, 'cancel')).status, 404);
  assert.equal((await tripAct(woman, trip, 'cancel')).status, 403);
  const res = await tripAct(driver, trip, 'cancel', { reason: 'Panne' });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.trip.status, 'cancelled');
  assert.equal(res.body.data.trip.cancelReason, 'Panne');

  assert.equal((await getRequest(woman, pending)).status, 'cancelled');
  assert.equal((await getRequest(woman2, accepted)).status, 'cancelled');
  assert.equal((await requestOn(man, trip)).body.error.code, 'TRIP_CLOSED');
  assert.equal((await tripAct(driver, trip, 'cancel')).status, 409);
});

// ---------------------------------------------------------------- confirmation

test('confirmation needs an accepted request, the right time, and each person separately while logged in', async () => {
  const trip = await newTrip();
  const request = await requested(woman, trip);

  assert.equal((await act(woman, request, 'confirm')).status, 409, 'not accepted yet');
  await act(driver, request, 'accept');
  const early = await act(woman, request, 'confirm');
  assert.equal(early.status, 409);
  assert.equal(early.body.error.code, 'TOO_EARLY');

  await departIn(trip, 60);
  assert.equal((await act(woman2, request, 'confirm')).status, 404, 'a stranger with the link');
  assert.equal((await act(admin, request, 'confirm')).status, 403);
  assert.equal((await api.post(`${REQUESTS}/${request.id}/confirm`)).status, 401);

  const first = await act(woman, request, 'confirm');
  assert.equal(first.status, 200);
  assert.deepEqual(first.body.data.request.confirmation, { mine: true, other: false, confirmed: false });
  const again = await act(woman, request, 'confirm');
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'ALREADY_CONFIRMED');

  const second = await act(driver, request, 'confirm');
  assert.deepEqual(second.body.data.request.confirmation, { mine: true, other: true, confirmed: true });
  const stored = await TripConfirmation.findOne({ tripRequest: request.id });
  assert.ok(stored.passengerConfirmedAt && stored.transporterConfirmedAt);
});

// ---------------------------------------------------------------- lifecycle and ratings

test('a trip is started only near departure, completed only once started, and cannot go back', async () => {
  const trip = await newTrip();

  const early = await tripAct(driver, trip, 'start');
  assert.equal(early.status, 409);
  assert.equal(early.body.error.code, 'TOO_EARLY');
  assert.equal((await tripAct(driver, trip, 'complete')).body.error.code, 'INVALID_TRANSITION');

  await departIn(trip, 90);
  assert.equal((await tripAct(woman, trip, 'start')).status, 403);
  assert.equal((await tripAct(maleDriver, trip, 'start')).status, 404);
  assert.equal((await tripAct(driver, trip, 'start')).body.data.trip.status, 'in_progress');
  assert.equal((await tripAct(driver, trip, 'start')).status, 409);
  assert.equal((await requestOn(woman, trip)).body.error.code, 'TRIP_CLOSED');

  assert.equal((await tripAct(driver, trip, 'complete')).body.data.trip.status, 'completed');
  assert.equal((await tripAct(driver, trip, 'cancel')).status, 409, 'a completed trip is final');
});

test('ratings: only after a completed trip confirmed by both, once each, with a public average', async () => {
  const trip = await newTrip();
  const request = await requested(woman, trip);
  await act(driver, request, 'accept');
  const rate = (session, body) => act(session, request, 'rating', body);

  assert.equal((await rate(woman, { score: 5 })).body.error.code, 'NOT_RATEABLE', 'before the trip');

  await departIn(trip, 60);
  await act(woman, request, 'confirm');
  await act(driver, request, 'confirm');
  await tripAct(driver, trip, 'start');
  assert.equal((await rate(woman, { score: 5 })).status, 409, 'not completed yet');
  await tripAct(driver, trip, 'complete');

  const detail = await getRequest(woman, request);
  assert.equal(detail.canRate, true);

  for (const body of [{ score: 0 }, { score: 6 }, { score: 4.5 }, { score: '5' }, { score: 5, ratee: man.user.id }, {}]) {
    assert.equal((await rate(woman, body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await rate(woman2, { score: 5 })).status, 404, 'a stranger');
  assert.equal((await rate(woman, { score: 5, comment: 'Conductrice ponctuelle' })).status, 201);
  assert.equal((await rate(woman, { score: 1 })).body.error.code, 'ALREADY_RATED');
  assert.equal((await rate(driver, { score: 4 })).status, 201, 'the other direction');
  assert.equal((await getRequest(woman, request)).canRate, false);

  const stored = await Rating.find({ tripRequest: request.id });
  assert.equal(stored.length, 2);
  const forDriver = stored.find((entry) => String(entry.ratee) === driver.user.id);
  assert.equal(String(forDriver.rater), woman.user.id, 'the rater comes from the login');

  const view = await api.get(`${TRIPS}/${trip.id}`).set(bearer(man.token));
  assert.deepEqual(view.body.data.trip.transporter.rating, { average: 5, count: 1 });
});