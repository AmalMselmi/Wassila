import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { createTestContext, bearer } from '../helpers/context.js';

const ctx = await createTestContext('wassila_test_safety');
const { api, models, sent, registerAndVerify, loginAs, createAdmin } = ctx;
const { LocationShare, SOSAlert, TripReport, AuditLog } = models;
const { consoleProvider } = await import('../../src/services/sms/console.provider.js');

const SAFETY = '/api/v1/safety';
const TRIPS = '/api/v1/trips';
const inDays = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

let driver;
let passenger;
let passengerCreds;
let outsider;
let admin;
let trip;

before(async () => {
  await ctx.start();
  driver = await loginAs(await registerAndVerify({ role: 'transporter' }));
  passengerCreds = await registerAndVerify();
  passenger = await loginAs(passengerCreds);
  outsider = await loginAs(await registerAndVerify());
  admin = await createAdmin();

  const created = await api.post(TRIPS).set(bearer(driver.token)).send({
    origin: { governorate: 'sfax' },
    destination: { governorate: 'tunis' },
    departureDate: inDays(5),
    seatsTotal: 3,
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  trip = created.body.data.trip;

  const request = await api.post(`${TRIPS}/${trip.id}/requests`).set(bearer(passenger.token)).send({ kind: 'passenger', seats: 1 });
  const accepted = await api.post(`/api/v1/trip-requests/${request.body.data.request.id}/accept`).set(bearer(driver.token));
  assert.equal(accepted.status, 200);
});
after(() => ctx.stop());

// ---------------------------------------------------------------- helpers

let phoneCounter = 0;
const nextPhone = () => `2011${String((phoneCounter += 1)).padStart(4, '0')}`;

const addContact = (session, body = {}) =>
  api.post(`${SAFETY}/contacts`).set(bearer(session.token)).send({ name: 'Maman', phone: nextPhone(), relationship: 'family', ...body });

async function newContact(session = passenger, body) {
  const res = await addContact(session, body);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data.contact;
}

const shareOn = (session, contacts, body = {}) =>
  api
    .post(`${SAFETY}/location-shares`)
    .set(bearer(session.token))
    .send({ tripId: trip.id, contactIds: contacts.map((contact) => contact.id), hours: 2, ...body });

const view = (token) => api.get(`${SAFETY}/view/${token}`);
const sos = (session, body = {}) => api.post(`${SAFETY}/sos`).set(bearer(session.token)).send(body);

// ---------------------------------------------------------------- trusted contacts

test('trusted contacts: normalised phone, validation, at most 3, no duplicates, private to the owner', async () => {
  const owner = await loginAs(await registerAndVerify());

  const first = await addContact(owner, { phone: '20 111 222' });
  assert.equal(first.status, 201);
  assert.equal(first.body.data.contact.phone, '+21620111222');

  const bad = [{ phone: '123' }, { name: 'x' }, { relationship: 'boss' }, { owner: outsider.user.id }, { isVerified: true }];
  for (const overrides of bad) assert.equal((await addContact(owner, overrides)).status, 400, JSON.stringify(overrides));

  const duplicate = await addContact(owner, { phone: '+21620111222' });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, 'CONTACT_EXISTS');

  await newContact(owner);
  await newContact(owner);
  const fourth = await addContact(owner);
  assert.equal(fourth.status, 409);
  assert.equal(fourth.body.error.code, 'TOO_MANY_CONTACTS');

  const mine = await api.get(`${SAFETY}/contacts`).set(bearer(owner.token));
  assert.equal(mine.body.data.contacts.length, 3);
  const others = await api.get(`${SAFETY}/contacts`).set(bearer(outsider.token));
  assert.equal(others.body.data.contacts.length, 0, 'contacts are private');

  const contactId = mine.body.data.contacts[0].id;
  assert.equal((await api.delete(`${SAFETY}/contacts/${contactId}`).set(bearer(outsider.token))).status, 404);
  assert.equal((await api.delete(`${SAFETY}/contacts/${contactId}`).set(bearer(owner.token))).status, 204);
  assert.equal((await api.get(`${SAFETY}/contacts`)).status, 401);
  assert.equal((await api.get(`${SAFETY}/contacts`).set(bearer(admin.token))).status, 403);
});

// ---------------------------------------------------------------- location sharing

test('sharing is opt-in, limited to the trip’s participants and the user’s own contacts, with 1 to 12 hours', async () => {
  const contact = await newContact();
  const foreign = await newContact(outsider);

  assert.equal((await shareOn(outsider, [foreign])).status, 404, 'not a participant of this trip');
  assert.equal((await shareOn(passenger, [foreign])).body.error.code, 'INVALID_CONTACTS');
  assert.equal((await shareOn(passenger, [contact], { hours: 13 })).status, 400);
  assert.equal((await shareOn(passenger, [contact], { hours: 0 })).status, 400);
  assert.equal((await shareOn(passenger, [contact], { hours: 1.5 })).status, 400);
  assert.equal((await shareOn(passenger, [])).status, 400);
  assert.equal((await shareOn(passenger, [contact, contact])).status, 400, 'each contact once');
  assert.equal((await shareOn(passenger, [contact], { tripId: 'abc' })).status, 400);
  assert.equal((await shareOn(passenger, [contact], { expiresAt: '2099-01-01' })).status, 400);
  assert.equal((await shareOn(admin, [contact])).status, 403);

  assert.equal((await shareOn(driver, [await newContact(driver)])).status, 201, 'the transporter can share too');
});

test('the link shows only the last point, never to the public, and stops working when revoked, replaced or expired', async () => {
  const contact = await newContact();
  const created = await shareOn(passenger, [contact]);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const { share, viewerToken } = created.body.data;
  assert.match(viewerToken, /^[A-Za-z0-9_-]{43}$/);

  const stored = await LocationShare.findById(share.id).select('+viewerTokenHash');
  assert.notEqual(stored.viewerTokenHash, viewerToken, 'only a hash is stored');
  assert.ok(!JSON.stringify((await api.get(`${SAFETY}/location-shares`).set(bearer(passenger.token))).body).includes(viewerToken));

  const noLocationYet = await view(viewerToken);
  assert.equal(noLocationYet.status, 200);
  assert.equal(noLocationYet.body.data.share.location, null);

  const update = (session, body) => api.put(`${SAFETY}/location-shares/${share.id}/location`).set(bearer(session.token)).send(body);
  assert.equal((await update(outsider, { lat: 1, lng: 1 })).status, 404, 'only the owner updates');
  assert.equal((await update(passenger, { lat: 91, lng: 10 })).status, 400);
  assert.equal((await update(passenger, { lat: 36.8, lng: 10.18, extra: 1 })).status, 400);
  assert.equal((await update(passenger, { lat: 36.8, lng: 10.18, accuracyM: 25 })).status, 204);

  const seen = await view(viewerToken);
  assert.equal(seen.body.data.share.location.lat, 36.8);
  const text = JSON.stringify(seen.body);
  for (const secret of [passengerCreds.phone, passenger.user.id, share.id, contact.phone, 'gender']) {
    assert.ok(!text.includes(secret), `leaked: ${secret}`);
  }
  assert.equal(seen.body.data.share.sharedBy, passenger.user.username);

  assert.equal((await view('A'.repeat(43))).status, 404, 'a guessed link');
  assert.equal((await view('short')).status, 400);
  assert.equal((await api.get(`${SAFETY}/view`)).status, 401, 'no public listing exists');
  // A new share replaces the old one.
  const replacement = await shareOn(passenger, [contact]);
  assert.equal((await view(viewerToken)).status, 404, 'the old link is dead');
  assert.equal((await view(replacement.body.data.viewerToken)).status, 200);

  // Revoking ends it.
  const newId = replacement.body.data.share.id;
  assert.equal((await api.delete(`${SAFETY}/location-shares/${newId}`).set(bearer(outsider.token))).status, 404);
  assert.equal((await api.delete(`${SAFETY}/location-shares/${newId}`).set(bearer(passenger.token))).status, 204);
  assert.equal((await view(replacement.body.data.viewerToken)).status, 404);
  assert.equal((await api.delete(`${SAFETY}/location-shares/${newId}`).set(bearer(passenger.token))).status, 404);

  // Expiring ends it too.
  const last = await shareOn(passenger, [contact]);
  await LocationShare.collection.updateOne(
    { _id: new mongoose.Types.ObjectId(last.body.data.share.id) },
    { $set: { expiresAt: new Date(Date.now() - 1000) } }
  );
  assert.equal((await view(last.body.data.viewerToken)).status, 404);
  assert.equal((await update(passenger, { lat: 1, lng: 1 })).status, 404);
  assert.equal((await api.get(`${SAFETY}/location-shares`).set(bearer(passenger.token))).body.data.shares.length, 0);
});

// ---------------------------------------------------------------- SOS

test('SOS notifies each contact, reports what really happened, and attaches a location only when sent', async () => {
  const user = await loginAs(await registerAndVerify({ role: 'transporter' }));
  const first = await newContact(user, { phone: '20999001' });
  const second = await newContact(user, { phone: '20999002' });
  const smsBefore = sent.length;

  const withLocation = await sos(user, { message: 'Panne en route', location: { lat: 35.8, lng: 10.6, accuracyM: 30 } });
  assert.equal(withLocation.status, 201, JSON.stringify(withLocation.body));
  const alert = withLocation.body.data.alert;
  assert.deepEqual(alert.contacts, { total: 2, sent: 2, queued: 0, failed: 0, notConfigured: 0 });
  assert.equal(alert.locationShared, true);
  assert.equal(sent.length, smsBefore + 2);
  assert.ok(sent.at(-1).text.includes('openstreetmap.org'));
  assert.deepEqual(sent.slice(-2).map((message) => message.to).sort(), [first.phone, second.phone].sort());

  const text = JSON.stringify(withLocation.body);
  assert.ok(!text.includes(first.phone) && !text.includes(second.phone), 'no contact phone in the response');
  const stored = await SOSAlert.findById(alert.id);
  assert.equal(stored.lastKnownLocation.lat, 35.8);

  const withoutLocation = await sos(user, {});
  assert.equal(withoutLocation.body.data.alert.locationShared, false);
  assert.ok(!sent.at(-1).text.includes('openstreetmap.org'), 'no location unless sent with the alert');
  assert.equal((await SOSAlert.findById(withoutLocation.body.data.alert.id)).lastKnownLocation, undefined);

  assert.ok(await AuditLog.exists({ action: 'sos.trigger', outcome: 'success' }));
});

test('a failing SMS is recorded as failed, and a user without contacts still gets an alert with nobody notified', async () => {
  const user = await loginAs(await registerAndVerify());
  await newContact(user, { phone: '20999011' });
  await newContact(user, { phone: '20999012' });

  consoleProvider.send.mock.mockImplementationOnce(async () => {
    throw new Error('provider down');
  });
  const partial = await sos(user, {});
  assert.equal(partial.status, 201);
  assert.equal(partial.body.data.alert.contacts.total, 2);
  assert.equal(partial.body.data.alert.contacts.failed, 1);
  assert.equal(partial.body.data.alert.contacts.sent, 1);

  const lonely = await loginAs(await registerAndVerify());
  const none = await sos(lonely, {});
  assert.equal(none.status, 201);
  assert.deepEqual(none.body.data.alert.contacts, { total: 0, sent: 0, queued: 0, failed: 0, notConfigured: 0 });
});

test('SOS input is validated, trips must be the user’s own, and alerts are private and cancellable only by their owner', async () => {
  const bad = [
    { message: 'x'.repeat(201) },
    { location: { lat: 99, lng: 0 } },
    { location: { lat: 1 } },
    { tripId: 'abc' },
    { status: 'resolved' },
    { user: outsider.user.id },
  ];
  for (const body of bad) assert.equal((await sos(passenger, body)).status, 400, JSON.stringify(body));
  assert.equal((await sos(outsider, { tripId: trip.id })).status, 404, 'not a participant of that trip');
  assert.equal((await sos(passenger, { tripId: trip.id })).status, 201);
  assert.equal((await sos(admin, {})).status, 403);
  assert.equal((await api.post(`${SAFETY}/sos`).send({})).status, 401);

  const created = (await sos(passenger, {})).body.data.alert;
  const cancel = (session) => api.post(`${SAFETY}/sos/${created.id}/cancel`).set(bearer(session.token));
  assert.equal((await cancel(outsider)).status, 404);
  assert.equal((await cancel(passenger)).body.data.alert.status, 'cancelled');
  assert.equal((await cancel(passenger)).status, 409);

  const mine = await api.get(`${SAFETY}/sos`).set(bearer(passenger.token));
  assert.ok(mine.body.data.alerts.length >= 2);
  assert.equal((await api.get(`${SAFETY}/sos`).set(bearer(outsider.token))).body.data.alerts.length, 0);
});

// ---------------------------------------------------------------- reports

test('incident reports: participants only, the reported person must be another participant, limited per trip', async () => {
  const report = (session, body = {}) =>
    api.post(`${SAFETY}/reports`).set(bearer(session.token)).send({
      tripId: trip.id,
      category: 'safety',
      description: 'Le conducteur a pris une route différente.',
      ...body,
    });

  assert.equal((await report(outsider)).status, 404, 'not a participant');
  assert.equal((await report(admin)).status, 403);
  assert.equal((await report(passenger, { description: 'court' })).status, 400);
  assert.equal((await report(passenger, { category: 'rumour' })).status, 400);
  assert.equal((await report(passenger, { status: 'resolved' })).status, 400);
  assert.equal((await report(passenger, { reportedUserId: passenger.user.id })).body.error.code, 'INVALID_REPORTED_USER');
  assert.equal((await report(passenger, { reportedUserId: outsider.user.id })).body.error.code, 'INVALID_REPORTED_USER');

  const ok = await report(passenger, { reportedUserId: driver.user.id });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.data.report.status, 'open');
  const stored = await TripReport.findById(ok.body.data.report.id);
  assert.equal(String(stored.reporter), passenger.user.id, 'the reporter comes from the login');
  assert.ok(await AuditLog.exists({ action: 'trip.report' }));

  for (let i = 0; i < 4; i += 1) assert.equal((await report(passenger)).status, 201);
  const sixth = await report(passenger);
  assert.equal(sixth.status, 409);
  assert.equal(sixth.body.error.code, 'TOO_MANY_REPORTS');
  assert.equal((await report(driver, { reportedUserId: passenger.user.id })).status, 201, 'the transporter can report too');
});