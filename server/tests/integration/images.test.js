import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { createTestContext, bearer } from '../helpers/context.js';

// Uploaded files go to a temporary folder, never to the real storage.
const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wassila-images-'));
process.env.STORAGE_DIR = storageDir;
const imagesDir = path.join(storageDir, 'images');

const ctx = await createTestContext('wassila_test_images');
const { api, models, registerAndVerify, loginAs, createAdmin } = ctx;
const { Product } = models;

const PRODUCTS = '/api/v1/products';
const UPLOADS = '/api/v1/uploads/images';

let owner;
let other;
let admin;

before(async () => {
  await ctx.start();
  owner = await loginAs(await registerAndVerify());
  other = await loginAs(await registerAndVerify());
  admin = await createAdmin();
});
after(async () => {
  await ctx.stop();
  await fs.rm(storageDir, { recursive: true, force: true });
});

// ---------------------------------------------------------------- helpers

const png = (width = 40, height = 30) =>
  sharp({ create: { width, height, channels: 3, background: '#c8102e' } }).png().toBuffer();

async function newProduct(session = owner) {
  const res = await api.post(PRODUCTS).set(bearer(session.token)).send({
    title: 'Olives',
    category: 'olive-products',
    priceMillimes: 4500,
    unit: 'kg',
    quantityAvailable: 10,
  });
  assert.equal(res.status, 201);
  return res.body.data.product;
}

const upload = (session, product, buffer, { filename = 'photo.png', contentType = 'image/png', field = 'image' } = {}) =>
  api.post(`${PRODUCTS}/${product.id}/images`).set(bearer(session.token)).attach(field, buffer, { filename, contentType });

const storedFiles = async () => (await fs.readdir(imagesDir).catch(() => [])).sort();

// ---------------------------------------------------------------- storing

test('an upload is re-encoded to WebP in two sizes and served publicly with long caching', async () => {
  const product = await newProduct();
  const res = await upload(owner, product, await png(2000, 1500));

  assert.equal(res.status, 201, JSON.stringify(res.body));
  const [id] = res.body.data.images;
  assert.match(id, /^[a-f0-9]{32}$/);

  const large = await sharp(path.join(imagesDir, `${id}.webp`)).metadata();
  const thumb = await sharp(path.join(imagesDir, `${id}.thumb.webp`)).metadata();
  assert.equal(large.format, 'webp');
  assert.ok(large.width <= 1200 && large.height <= 1200);
  assert.ok(thumb.width <= 360 && thumb.height <= 360);

  const served = await api.get(`${UPLOADS}/${id}.webp`);
  assert.equal(served.status, 200);
  assert.equal(served.headers['content-type'], 'image/webp');
  assert.match(served.headers['cache-control'], /immutable/);
  assert.equal((await api.get(`${UPLOADS}/${id}.thumb.webp`)).status, 200);

  const publicView = await api.get(`${PRODUCTS}/${product.id}`);
  assert.deepEqual(publicView.body.data.product.images, [id]);
});

test('metadata such as location data is removed from the stored image', async () => {
  const secret = 'secret-farm-location';
  const withExif = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#00aa00' } })
    .jpeg()
    .withExif({ IFD0: { ImageDescription: secret } })
    .toBuffer();
  assert.ok(withExif.includes(secret), 'the test image really carries the metadata');

  const product = await newProduct();
  const res = await upload(owner, product, withExif, { filename: 'farm.jpg', contentType: 'image/jpeg' });
  assert.equal(res.status, 201, JSON.stringify(res.body));

  const [id] = res.body.data.images;
  const stored = await fs.readFile(path.join(imagesDir, `${id}.webp`));
  assert.ok(!stored.includes(secret), 'metadata is gone');
  assert.equal((await sharp(stored).metadata()).exif, undefined);
});

// ---------------------------------------------------------------- rejected files

test('files that are not real images are rejected, whatever their name or declared type', async () => {
  const product = await newProduct();
  const filesBefore = await storedFiles();

  const fakes = [
    ['text named .png', Buffer.from('this is not an image at all, just text'), 'a.png', 'image/png'],
    ['PDF declared as JPEG', Buffer.from('%PDF-1.4 fake pdf content here'), 'a.jpg', 'image/jpeg'],
    ['SVG with a script', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'a.svg', 'image/svg+xml'],
    ['GIF', Buffer.from('GIF89a000000000000000000000000'), 'a.gif', 'image/gif'],
    ['PNG header with garbage', Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 7)]), 'a.png', 'image/png'],
    ['truncated JPEG', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(40)]), 'a.jpg', 'image/jpeg'],
    ['empty file', Buffer.alloc(0), 'a.png', 'image/png'],
  ];
  for (const [label, buffer, filename, contentType] of fakes) {
    const res = await upload(owner, product, buffer, { filename, contentType });
    assert.equal(res.status, 400, label);
    assert.equal(res.body.error.code, 'INVALID_IMAGE', label);
  }

  assert.deepEqual(await storedFiles(), filesBefore, 'nothing was written to disk');
  assert.equal((await Product.findById(product.id)).images.length, 0);
});

test('malformed uploads are rejected: no file, wrong field name, extra fields', async () => {
  const product = await newProduct();
  const url = `${PRODUCTS}/${product.id}/images`;

  const none = await api.post(url).set(bearer(owner.token)).send({});
  assert.equal(none.status, 400);
  assert.equal(none.body.error.code, 'NO_FILE');

  const wrongField = await upload(owner, product, await png(), { field: 'file' });
  assert.equal(wrongField.status, 400);

  const extra = await api
    .post(url)
    .set(bearer(owner.token))
    .field('note', 'hello')
    .attach('image', await png(), { filename: 'a.png', contentType: 'image/png' });
  assert.equal(extra.status, 400);
});

test('files over 3 MB are refused, and so are images with too many pixels', async () => {
  const product = await newProduct();

  const big = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(3.5 * 1024 * 1024, 1)]);
  const tooLarge = await upload(owner, product, big);
  assert.equal(tooLarge.status, 413);
  assert.equal(tooLarge.body.error.code, 'FILE_TOO_LARGE');

  // Small to download, huge once decoded: a decompression bomb.
  const bomb = await sharp({ create: { width: 5000, height: 5000, channels: 3, background: '#000000' } })
    .png({ compressionLevel: 9 })
    .toBuffer();
  assert.ok(bomb.length < 3 * 1024 * 1024, 'the bomb is small on disk');
  const refused = await upload(owner, product, bomb);
  assert.equal(refused.status, 400);
  assert.equal(refused.body.error.code, 'INVALID_IMAGE');
});

// ---------------------------------------------------------------- permissions and limits

test('only the owner can add photos (404 for others, 403 for administrators, 401 for visitors)', async () => {
  const product = await newProduct();
  const picture = await png();

  assert.equal((await api.post(`${PRODUCTS}/${product.id}/images`).attach('image', picture, 'a.png')).status, 401);
  assert.equal((await upload(admin, product, picture)).status, 403);
  assert.equal((await upload(other, product, picture)).status, 404);
  assert.equal((await upload(owner, { id: new mongoose.Types.ObjectId().toString() }, picture)).status, 404);

  const removed = await newProduct();
  await api.delete(`${PRODUCTS}/${removed.id}`).set(bearer(owner.token));
  assert.equal((await upload(owner, removed, picture)).status, 404);

  assert.equal((await Product.findById(product.id)).images.length, 0);
  assert.equal((await upload(owner, product, picture)).status, 201);
});

test('a product can have at most 5 photos, and nothing extra stays on disk', async () => {
  const product = await newProduct();
  const picture = await png();
  const filesBefore = (await storedFiles()).length;

  for (let i = 0; i < 5; i += 1) assert.equal((await upload(owner, product, picture)).status, 201);
  const sixth = await upload(owner, product, picture);
  assert.equal(sixth.status, 409);
  assert.equal(sixth.body.error.code, 'TOO_MANY_IMAGES');

  assert.equal((await Product.findById(product.id)).images.length, 5);
  assert.equal((await storedFiles()).length, filesBefore + 10, '5 photos x 2 sizes');
});

test('deleting a photo removes it from the product and from disk, and only for the owner', async () => {
  const product = await newProduct();
  const otherProduct = await newProduct(other);
  const [id] = (await upload(owner, product, await png())).body.data.images;
  const [foreignId] = (await upload(other, otherProduct, await png())).body.data.images;
  const deleteUrl = (productId, imageId) => `${PRODUCTS}/${productId}/images/${imageId}`;

  assert.equal((await api.delete(deleteUrl(product.id, id)).set(bearer(other.token))).status, 404);
  assert.equal((await api.delete(deleteUrl(product.id, foreignId)).set(bearer(owner.token))).status, 404, 'another product’s photo');
  assert.equal((await api.delete(deleteUrl(product.id, 'zzz')).set(bearer(owner.token))).status, 400);
  assert.equal((await api.delete(deleteUrl(product.id, id)).set(bearer(admin.token))).status, 403);
  assert.ok((await storedFiles()).includes(`${foreignId}.webp`), 'the other seller’s photo is untouched');

  const res = await api.delete(deleteUrl(product.id, id)).set(bearer(owner.token));
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data.images, []);
  const files = await storedFiles();
  assert.ok(!files.includes(`${id}.webp`) && !files.includes(`${id}.thumb.webp`));
  assert.equal((await api.get(`${UPLOADS}/${id}.webp`)).status, 404);
  assert.equal((await api.delete(deleteUrl(product.id, id)).set(bearer(owner.token))).status, 404, 'already gone');
});

// ---------------------------------------------------------------- serving

test('only well-formed names of existing files are served, and no path can escape the folder', async () => {
  const product = await newProduct();
  const [id] = (await upload(owner, product, await png())).body.data.images;

  const bad = [
    `${'a'.repeat(32)}.webp`,
    'x.webp',
    `${id}.png`,
    `${id}.webp.exe`,
    '..%2F..%2Fetc%2Fpasswd',
    '%2e%2e%2f%2e%2e%2fpackage.json',
    `${id}.thumb.thumb.webp`,
  ];
  for (const name of bad) {
    const res = await api.get(`${UPLOADS}/${name}`);
    assert.equal(res.status, 404, name);
    assert.equal(res.body.error?.code, 'NOT_FOUND', name);
  }
  assert.equal((await api.get(`${UPLOADS}/${id}.webp`)).status, 200);
});