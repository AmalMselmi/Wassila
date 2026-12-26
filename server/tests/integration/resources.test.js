import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { createTestContext, bearer } from '../helpers/context.js';

// Files go to a temporary folder, never to the real storage.
const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wassila-docs-'));
process.env.STORAGE_DIR = storageDir;
const documentsDir = path.join(storageDir, 'documents');

const ctx = await createTestContext('wassila_test_resources');
const { api, models, registerAndVerify, loginAs, createAdmin } = ctx;
const { AgriculturalResource, AuditLog, Notification } = models;

const URL = '/api/v1/resources';
const ADMIN_URL = '/api/v1/admin/resources';

let author;
let reader;
let admin;

before(async () => {
  await ctx.start();
  author = await loginAs(await registerAndVerify());
  reader = await loginAs(await registerAndVerify());
  admin = await createAdmin();
});
after(async () => {
  await ctx.stop();
  await fs.rm(storageDir, { recursive: true, force: true });
});

// ---------------------------------------------------------------- helpers

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
const DOCX = Buffer.concat([
  Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  Buffer.from('[Content_Types].xml word/document.xml padding padding padding'),
]);
const DOCX_WITH_MACROS = Buffer.concat([DOCX, Buffer.from(' word/vbaProject.bin')]);

const fields = { title: 'Guide de l’irrigation', description: 'Comment arroser les oliviers en été.', category: 'irrigation' };

function submit(session, file, { name = 'guide.pdf', type = 'application/pdf', extra = {} } = {}) {
  let request = api.post(URL).set(bearer(session.token));
  for (const [key, value] of Object.entries({ ...fields, ...extra })) request = request.field(key, value);
  return file ? request.attach('file', file, { filename: name, contentType: type }) : request;
}

async function newResource(session = author, file = PDF) {
  const res = await submit(session, file);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data.resource;
}

const storedFiles = async () => (await fs.readdir(documentsDir).catch(() => [])).sort();

// ---------------------------------------------------------------- uploading

test('a PDF and a Word document are accepted, stored under random names, and start as pending', async () => {
  const pdf = await newResource(author, PDF);
  const docx = await newResource(author, DOCX);

  assert.equal(pdf.status, 'pending');
  assert.equal(pdf.file.mimeType, 'application/pdf');
  assert.equal(docx.file.mimeType, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.equal(pdf.file.scanned, false, 'never claimed as scanned');

  const files = await storedFiles();
  assert.ok(files.every((name) => /^[a-f0-9]{32}\.bin$/.test(name)), 'random names, no original name or extension');
  const text = JSON.stringify(pdf);
  assert.ok(!text.includes('storageKey') && !text.includes(files[0].slice(0, 32)), 'the storage name is never exposed');

  const stored = await AgriculturalResource.findById(pdf.id);
  assert.equal(String(stored.author), author.user.id);
  assert.match(stored.file.sha256, /^[a-f0-9]{64}$/);
});

test('files that are not real documents are refused, whatever their name or declared type', async () => {
  const before = await storedFiles();
  const fakes = [
    ['text named .pdf', Buffer.from('just some text, not a pdf at all'), 'a.pdf', 'application/pdf'],
    ['PDF header without a trailer', Buffer.from('%PDF-1.4 truncated content with no end marker at all'), 'a.pdf', 'application/pdf'],
    ['a program declared as PDF', Buffer.concat([Buffer.from('MZ'), Buffer.alloc(100, 1)]), 'a.pdf', 'application/pdf'],
    ['an HTML page', Buffer.from('<html><script>alert(1)</script></html>'), 'a.docx', 'text/html'],
    ['a zip that is not a Word document', Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(100, 2)]), 'a.docx', 'application/zip'],
    ['a Word document with macros', DOCX_WITH_MACROS, 'a.docx', 'application/msword'],
    ['an empty file', Buffer.alloc(0), 'a.pdf', 'application/pdf'],
  ];
  for (const [label, buffer, name, type] of fakes) {
    const res = await submit(author, buffer, { name, type });
    assert.equal(res.status, 400, label);
    assert.equal(res.body.error.code, 'INVALID_DOCUMENT', label);
  }
  assert.deepEqual(await storedFiles(), before, 'nothing was written');
});

test('oversized files, wrong fields and bad text data are refused', async () => {
  const before = await storedFiles();
  const big = Buffer.concat([PDF, Buffer.alloc(11 * 1024 * 1024)]);
  const tooLarge = await submit(author, big);
  assert.equal(tooLarge.status, 413);
  assert.equal(tooLarge.body.error.code, 'FILE_TOO_LARGE');

  const wrongField = await api.post(URL).set(bearer(author.token)).field('title', fields.title).field('description', fields.description).field('category', fields.category).attach('document', PDF, 'a.pdf');
  assert.equal(wrongField.status, 400);

  for (const extra of [{ status: 'approved' }, { author: reader.user.id }, { category: 'weapons' }, { title: 'ab' }, { description: 'court' }]) {
    assert.equal((await submit(author, PDF, { extra })).status, 400, JSON.stringify(extra));
  }
  assert.deepEqual(await storedFiles(), before);
});

test('only members and transporters submit resources', async () => {
  assert.equal((await api.post(URL).field('title', 'x')).status, 401);
  assert.equal((await submit(admin, PDF)).status, 403);
});

// ---------------------------------------------------------------- visibility and download

test('pending resources are visible only to their author and administrators, and never downloadable by others', async () => {
  const resource = await newResource();

  const asAuthor = await api.get(`${URL}/${resource.id}`).set(bearer(author.token));
  assert.equal(asAuthor.body.data.resource.status, 'pending');
  assert.equal((await api.get(`${URL}/${resource.id}`).set(bearer(admin.token))).status, 200);
  assert.equal((await api.get(`${URL}/${resource.id}`).set(bearer(reader.token))).status, 404);
  assert.equal((await api.get(`${URL}/${resource.id}/download`).set(bearer(reader.token))).status, 404);
  assert.equal((await api.get(`${URL}/${resource.id}/download`)).status, 401);

  const library = await api.get(URL).set(bearer(reader.token));
  assert.ok(!library.body.data.items.some((item) => item.id === resource.id));
  const mine = await api.get(`${URL}/mine`).set(bearer(author.token));
  assert.ok(mine.body.data.items.some((item) => item.id === resource.id));
  assert.equal((await api.get(`${URL}/mine`).set(bearer(admin.token))).status, 403);

  assert.equal((await api.get(`${URL}/not-an-id`).set(bearer(reader.token))).status, 400);
  assert.equal((await api.get(`${URL}/${new mongoose.Types.ObjectId()}`).set(bearer(reader.token))).status, 404);
});

test('documents are not served by any public path, and downloads are safe attachments', async () => {
  const resource = await newResource(author, DOCX);
  const key = (await storedFiles()).at(-1).slice(0, 32);
  assert.equal((await api.get(`/api/v1/uploads/documents/${key}.bin`)).status, 404);
  assert.equal((await api.get(`/api/v1/uploads/images/${key}.webp`)).status, 404);

  await api.post(`${ADMIN_URL}/${resource.id}/approve`).set(bearer(admin.token));
  const res = await api.get(`${URL}/${resource.id}/download`).set(bearer(reader.token)).buffer(true).parse((response, done) => {
    const chunks = [];
    response.on('data', (chunk) => chunks.push(chunk));
    response.on('end', () => done(null, Buffer.concat(chunks)));
  });

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, DOCX, 'the exact file');
  assert.equal(res.headers['content-type'], 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.match(res.headers['content-disposition'], /^attachment; filename="Guide-de-l-irrigation\.docx"$/);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.match(res.headers['cache-control'], /no-store/);
  assert.equal((await AgriculturalResource.findById(resource.id)).downloadCount, 1);
});

test('the download type comes from the file’s content, not from what the uploader declared', async () => {
  const resource = await newResource(author, PDF); // uploaded declaring "application/pdf" with a .pdf name
  const spoofed = await submit(author, PDF, { name: 'x.html', type: 'text/html' });
  assert.equal(spoofed.body.data.resource.file.mimeType, 'application/pdf');
  assert.match(spoofed.body.data.resource.file.name, /x\.html/, 'the display name is kept as text only');

  await api.post(`${ADMIN_URL}/${spoofed.body.data.resource.id}/approve`).set(bearer(admin.token));
  const res = await api.get(`${URL}/${spoofed.body.data.resource.id}/download`).set(bearer(reader.token));
  assert.equal(res.headers['content-type'], 'application/pdf');
  assert.match(res.headers['content-disposition'], /\.pdf"$/);
  assert.ok(resource.id);
});

// ---------------------------------------------------------------- moderation

test('administrators approve or reject (a reason is mandatory), others cannot, and decisions are final and audited', async () => {
  const toApprove = await newResource();
  const toReject = await newResource();

  for (const session of [author, reader]) {
    assert.equal((await api.get(ADMIN_URL).set(bearer(session.token))).status, 403);
    assert.equal((await api.post(`${ADMIN_URL}/${toApprove.id}/approve`).set(bearer(session.token))).status, 403);
  }
  assert.equal((await api.get(ADMIN_URL)).status, 401);

  const queue = await api.get(ADMIN_URL).set(bearer(admin.token));
  assert.ok(queue.body.data.items.some((item) => item.id === toApprove.id));

  const noReason = await api.post(`${ADMIN_URL}/${toReject.id}/reject`).set(bearer(admin.token)).send({});
  assert.equal(noReason.status, 400);
  assert.equal((await api.post(`${ADMIN_URL}/${toReject.id}/reject`).set(bearer(admin.token)).send({ reason: 'non' })).status, 400);

  const approved = await api.post(`${ADMIN_URL}/${toApprove.id}/approve`).set(bearer(admin.token));
  assert.equal(approved.body.data.resource.status, 'approved');
  const rejected = await api.post(`${ADMIN_URL}/${toReject.id}/reject`).set(bearer(admin.token)).send({ reason: 'Contenu publicitaire' });
  assert.equal(rejected.body.data.resource.status, 'rejected');

  assert.equal((await api.post(`${ADMIN_URL}/${toApprove.id}/reject`).set(bearer(admin.token)).send({ reason: 'Trop tard' })).status, 409);
  assert.equal((await api.post(`${ADMIN_URL}/${toReject.id}/approve`).set(bearer(admin.token))).status, 409);

  // Approved: visible to everyone, without review details. Rejected: author only, with the reason.
  const asReader = await api.get(`${URL}/${toApprove.id}`).set(bearer(reader.token));
  assert.equal(asReader.status, 200);
  assert.equal(asReader.body.data.resource.status, undefined);
  assert.equal((await api.get(`${URL}/${toReject.id}`).set(bearer(reader.token))).status, 404);
  const asAuthor = await api.get(`${URL}/${toReject.id}`).set(bearer(author.token));
  assert.equal(asAuthor.body.data.resource.rejectionReason, 'Contenu publicitaire');

  assert.ok(await AuditLog.exists({ action: 'resource.approve', outcome: 'success' }));
  assert.ok(await AuditLog.exists({ action: 'resource.reject', outcome: 'success' }));
  assert.ok(await Notification.exists({ user: author.user.id, type: 'resource_approved' }));
  assert.ok(await Notification.exists({ user: author.user.id, type: 'resource_rejected' }));
});

test('library listing supports filters and search, and only shows approved resources', async () => {
  const a = await newResource();
  await api.post(`${ADMIN_URL}/${a.id}/approve`).set(bearer(admin.token));
  const b = await submit(author, PDF, { extra: { title: 'Zebra stockage', category: 'harvest-post-harvest', language: 'ar' } });
  assert.equal(b.status, 201, JSON.stringify(b.body));
  await api.post(`${ADMIN_URL}/${b.body.data.resource.id}/approve`).set(bearer(admin.token));
  await newResource(); // stays pending

  const all = await api.get(URL).set(bearer(reader.token));
  assert.ok(all.body.data.items.every((item) => item.status === undefined), 'approved only');
  assert.deepEqual((await api.get(`${URL}?q=zebra`).set(bearer(reader.token))).body.data.items.map((item) => item.id), [b.body.data.resource.id]);
  assert.equal((await api.get(`${URL}?language=ar&category=harvest-post-harvest`).set(bearer(reader.token))).body.data.items.length, 1);
  for (const query of ['?category=weapons', '?limit=1000', '?unknown=1', '?q=a']) {
    assert.equal((await api.get(`${URL}${query}`).set(bearer(reader.token))).status, 400, query);
  }
});

test('an author can withdraw their resource, which deletes the file; others cannot', async () => {
  const resource = await newResource();
  const before = (await storedFiles()).length;

  assert.equal((await api.delete(`${URL}/${resource.id}`).set(bearer(reader.token))).status, 404);
  assert.equal((await api.delete(`${URL}/${resource.id}`).set(bearer(admin.token))).status, 403);
  assert.equal((await api.delete(`${URL}/${resource.id}`).set(bearer(author.token))).status, 204);

  assert.equal((await storedFiles()).length, before - 1, 'the file is gone');
  assert.equal((await api.get(`${URL}/${resource.id}`).set(bearer(author.token))).status, 404);
  assert.equal((await api.delete(`${URL}/${resource.id}`).set(bearer(author.token))).status, 404);
});