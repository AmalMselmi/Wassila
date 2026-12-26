import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { createTestContext, bearer } from '../helpers/context.js';

// Files go to a temporary folder, never to the real storage.
const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wassila-verification-'));
process.env.STORAGE_DIR = storageDir;
const verificationDir = path.join(storageDir, 'verification');

const ctx = await createTestContext('wassila_test_verification');
const { api, models, registerAndVerify, loginAs, createAdmin } = ctx;
const { User, VerificationRequest, AuditLog, Notification } = models;

const URL = '/api/v1/verification';
const ADMIN_URL = '/api/v1/admin/verifications';

let admin;

before(async () => {
  await ctx.start();
  admin = await createAdmin();
});
after(async () => {
  await ctx.stop();
  await fs.rm(storageDir, { recursive: true, force: true });
});

// ---------------------------------------------------------------- helpers

const png = (color = '#336699') =>
  sharp({ create: { width: 60, height: 40, channels: 3, background: color } }).png().toBuffer();
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
const newMember = async (overrides) => loginAs(await registerAndVerify(overrides));
const storedFiles = async () => (await fs.readdir(verificationDir).catch(() => [])).sort();

async function send(session, method, files) {
  let request = api.post(URL).set(bearer(session.token)).field('method', method);
  for (const [field, [buffer, name, type]] of Object.entries(files)) {
    request = request.attach(field, buffer, { filename: name, contentType: type });
  }
  return request;
}

async function selfieAndId(session) {
  return send(session, 'selfie_id', {
    selfie: [await png('#cc3333'), 'me.png', 'image/png'],
    idFront: [await png('#33cc33'), 'id.png', 'image/png'],
  });
}

// ---------------------------------------------------------------- submitting

test('a selfie and an ID are accepted, encrypted on disk, and never returned to the user', async () => {
  const user = await newMember();
  const res = await selfieAndId(user);

  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.data.request.status, 'pending');
  const text = JSON.stringify(res.body);
  assert.ok(!text.includes('storageKey') && !text.includes('"iv"') && !text.includes('authTag'));

  const files = await storedFiles();
  assert.equal(files.length, 2);
  assert.ok(files.every((name) => /^[a-f0-9]{32}\.enc$/.test(name)));
  for (const name of files) {
    const bytes = await fs.readFile(path.join(verificationDir, name));
    assert.ok(bytes.length > 0);
    assert.ok(!(bytes[0] === 0xff && bytes[1] === 0xd8), 'not a readable JPEG: it is encrypted');
    assert.ok(!(bytes[0] === 0x89 && bytes[1] === 0x50), 'not a readable PNG: it is encrypted');
  }

  assert.equal((await User.findById(user.user.id)).verification.identityStatus, 'pending');
  const mine = await api.get(`${URL}/me`).set(bearer(user.token));
  assert.equal(mine.body.data.identityStatus, 'pending');
  assert.equal(mine.body.data.request.method, 'selfie_id');
  assert.ok(await AuditLog.exists({ action: 'verification.submit' }));
});

test('invalid submissions are refused and leave nothing on disk', async () => {
  const user = await newMember();
  const before = await storedFiles();
  const good = await png();
  const attempts = [
    ['driving documents for a member', () => send(user, 'driver_documents', { license: [PDF, 'l.pdf', 'application/pdf'], vehicleDocument: [PDF, 'v.pdf', 'application/pdf'] }), 403],
    ['missing ID', () => send(user, 'selfie_id', { selfie: [good, 'a.png', 'image/png'] }), 400],
    ['text declared as image', () => send(user, 'selfie_id', { selfie: [Buffer.from('not an image'), 'a.png', 'image/png'], idFront: [good, 'b.png', 'image/png'] }), 400],
    ['PDF as a selfie', () => send(user, 'selfie_id', { selfie: [PDF, 'a.pdf', 'application/pdf'], idFront: [good, 'b.png', 'image/png'] }), 400],
    ['file for another method', () => send(user, 'selfie_id', { selfie: [good, 'a.png', 'image/png'], idFront: [good, 'b.png', 'image/png'], license: [good, 'c.png', 'image/png'] }), 400],
    ['unknown method', () => send(user, 'hacked', { selfie: [good, 'a.png', 'image/png'], idFront: [good, 'b.png', 'image/png'] }), 400],
  ];
  for (const [label, attempt, status] of attempts) {
    assert.equal((await attempt()).status, status, label);
  }
  const bomb = await sharp({ create: { width: 5000, height: 5000, channels: 3, background: '#000000' } }).png({ compressionLevel: 9 }).toBuffer();
  assert.equal((await send(user, 'selfie_id', { selfie: [bomb, 'a.png', 'image/png'], idFront: [good, 'b.png', 'image/png'] })).status, 400, 'decompression bomb');

  assert.deepEqual(await storedFiles(), before, 'nothing was written');
  assert.equal(await VerificationRequest.countDocuments({ user: user.user.id }), 0);
  assert.equal((await User.findById(user.user.id)).verification.identityStatus, 'unverified');
});

test('one request at a time, and only members and transporters can submit', async () => {
  const user = await newMember();
  assert.equal((await selfieAndId(user)).status, 201);
  const again = await selfieAndId(user);
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'REQUEST_PENDING');
  assert.equal(await VerificationRequest.countDocuments({ user: user.user.id }), 1);

  assert.equal((await api.post(URL)).status, 401);
  assert.equal((await selfieAndId(admin)).status, 403);
});

test('transporters can send driving documents', async () => {
  const driver = await newMember({ role: 'transporter' });
  const res = await send(driver, 'driver_documents', {
    license: [PDF, 'licence.pdf', 'application/pdf'],
    vehicleDocument: [await png(), 'carte-grise.png', 'image/png'],
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.data.request.method, 'driver_documents');
});

// ---------------------------------------------------------------- administrators

test('only administrators review: they list requests, view one image at a time (audited), and nobody else can', async () => {
  const user = await newMember();
  const other = await newMember();
  await selfieAndId(user);
  const request = await VerificationRequest.findOne({ user: user.user.id });

  for (const session of [user, other]) {
    assert.equal((await api.get(ADMIN_URL).set(bearer(session.token))).status, 403);
    assert.equal((await api.get(`${ADMIN_URL}/${request.id}/files/0`).set(bearer(session.token))).status, 403);
    assert.equal((await api.post(`${ADMIN_URL}/${request.id}/approve`).set(bearer(session.token))).status, 403);
  }
  assert.equal((await api.get(ADMIN_URL)).status, 401);

  const list = await api.get(ADMIN_URL).set(bearer(admin.token));
  const item = list.body.data.items.find((entry) => entry.id === request.id);
  assert.equal(item.user.username, user.user.username);
  assert.deepEqual(item.files.map((file) => file.kind).sort(), ['id_front', 'selfie']);
  assert.ok(!JSON.stringify(list.body).includes('storageKey'));

  const view = await api.get(`${ADMIN_URL}/${request.id}/files/0`).set(bearer(admin.token));
  assert.equal(view.status, 200);
  assert.equal(view.headers['content-type'], 'image/jpeg');
  assert.match(view.headers['cache-control'], /no-store/);
  assert.ok(view.body[0] === 0xff && view.body[1] === 0xd8, 'decrypted to a real JPEG, re-encoded without metadata');
  assert.ok(await AuditLog.exists({ action: 'verification.view_file', outcome: 'success' }));

  assert.equal((await api.get(`${ADMIN_URL}/${request.id}/files/9`).set(bearer(admin.token))).status, 400);
  assert.equal((await api.get(`${ADMIN_URL}/${request.id}/files/4`).set(bearer(admin.token))).status, 404);
  assert.equal((await api.get(`${ADMIN_URL}/${new mongoose.Types.ObjectId()}/files/0`).set(bearer(admin.token))).status, 404);
});

test('approving verifies the account and permanently deletes the images', async () => {
  const user = await newMember();
  await selfieAndId(user);
  const request = await VerificationRequest.findOne({ user: user.user.id });
  const before = (await storedFiles()).length;

  const res = await api.post(`${ADMIN_URL}/${request.id}/approve`).set(bearer(admin.token));
  assert.equal(res.status, 200);

  const stored = await User.findById(user.user.id);
  assert.equal(stored.verification.identityStatus, 'verified');
  assert.equal(stored.verification.identityMethod, 'selfie_id');
  assert.equal(String(stored.verification.identityVerifiedBy), admin.user.id);

  assert.equal((await storedFiles()).length, before - 2, 'the files are gone from disk');
  const afterDecision = await VerificationRequest.findById(request.id);
  assert.deepEqual(afterDecision.files, []);
  assert.ok(afterDecision.filesPurgedAt);
  assert.equal((await api.get(`${ADMIN_URL}/${request.id}/files/0`).set(bearer(admin.token))).status, 404);

  assert.equal((await api.post(`${ADMIN_URL}/${request.id}/approve`).set(bearer(admin.token))).status, 409, 'final');
  assert.ok(await AuditLog.exists({ action: 'verification.approve' }));
  assert.ok(await Notification.exists({ user: user.user.id, type: 'identity_approved' }));
  assert.equal((await selfieAndId(user)).status, 409, 'already verified');
  const mine = await api.get(`${URL}/me`).set(bearer(user.token));
  assert.equal(mine.body.data.identityStatus, 'verified');

  // The public profile now shows the verified badge, and nothing else about the check.
  const profile = await api.get(`/api/v1/users/${user.user.id}`).set(bearer(user.token));
  assert.equal(profile.body.data.user.identityVerified, true);
});

test('rejecting needs a reason, deletes the images, and lets the user try again', async () => {
  const user = await newMember();
  await selfieAndId(user);
  const request = await VerificationRequest.findOne({ user: user.user.id });
  const reject = (body) => api.post(`${ADMIN_URL}/${request.id}/reject`).set(bearer(admin.token)).send(body);

  assert.equal((await reject({})).status, 400);
  assert.equal((await reject({ reason: 'non' })).status, 400);
  const before = (await storedFiles()).length;
  assert.equal((await reject({ reason: 'La photo de la pièce est floue' })).status, 200);

  assert.equal((await storedFiles()).length, before - 2);
  const stored = await User.findById(user.user.id);
  assert.equal(stored.verification.identityStatus, 'rejected');
  const mine = await api.get(`${URL}/me`).set(bearer(user.token));
  assert.equal(mine.body.data.request.rejectionReason, 'La photo de la pièce est floue');
  assert.ok(await Notification.exists({ user: user.user.id, type: 'identity_rejected' }));

  assert.equal((await selfieAndId(user)).status, 201, 'a new request is possible after a rejection');
});