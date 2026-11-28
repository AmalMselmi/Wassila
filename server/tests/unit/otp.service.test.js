import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

// Each test file uses its OWN database, because node runs test files in parallel.
const TEST_DB = 'wassila_test_otp';
process.env.MONGODB_URI = process.env.MONGODB_URI.replace(/\/wassila(\?|$)/, `/${TEST_DB}$1`);

const { connectDatabase, disconnectDatabase } = await import('../../src/config/database.js');
const { default: OtpCode } = await import('../../src/models/OtpCode.js');
const { createOtp, verifyOtp } = await import('../../src/services/otp.service.js');

const PURPOSE = 'phone_verification';
const newUserId = () => new mongoose.Types.ObjectId();
const codeFrom = (text) => text.match(/\d{6}/)[0];
const wrongCodeFor = (code) => (code === '000000' ? '111111' : '000000');
const rejectsWith = (code) => (err) => err.code === code;

// A fake SMS sender that records messages instead of sending them.
function fakeSender() {
  const sent = [];
  return { sent, send: async ({ to, text }) => void sent.push({ to, text }) };
}

async function issue(userId, purpose = PURPOSE, language = 'fr') {
  const sender = fakeSender();
  await createOtp({ userId, phone: '+21600000099', purpose, language }, { send: sender.send });
  return codeFrom(sender.sent[0].text);
}

before(async () => {
  await connectDatabase();
  assert.equal(mongoose.connection.name, TEST_DB, 'tests must use their own test database');
  await OtpCode.collection.deleteMany({});
});

after(async () => {
  if (mongoose.connection.name === TEST_DB) {
    await mongoose.connection.dropDatabase();
  }
  await disconnectDatabase();
});

test('a correct code verifies exactly once', async () => {
  const userId = newUserId();
  const code = await issue(userId);
  assert.equal(await verifyOtp({ userId, purpose: PURPOSE, code }), true);
  await assert.rejects(verifyOtp({ userId, purpose: PURPOSE, code }), rejectsWith('OTP_INVALID'));
});

test('a wrong code is rejected, and the right one still works afterwards', async () => {
  const userId = newUserId();
  const code = await issue(userId);
  await assert.rejects(verifyOtp({ userId, purpose: PURPOSE, code: wrongCodeFor(code) }), rejectsWith('OTP_INVALID'));
  assert.equal(await verifyOtp({ userId, purpose: PURPOSE, code }), true);
});

test('after 5 wrong attempts the code is locked, even for the right code', async () => {
  const userId = newUserId();
  const code = await issue(userId);
  for (let i = 0; i < 5; i += 1) {
    await assert.rejects(verifyOtp({ userId, purpose: PURPOSE, code: wrongCodeFor(code) }), rejectsWith('OTP_INVALID'));
  }
  await assert.rejects(verifyOtp({ userId, purpose: PURPOSE, code }), rejectsWith('OTP_INVALID'));
});

test('an expired code is rejected', async () => {
  const userId = newUserId();
  const code = await issue(userId);
  await OtpCode.collection.updateMany({ user: userId }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  await assert.rejects(verifyOtp({ userId, purpose: PURPOSE, code }), rejectsWith('OTP_INVALID'));
});

test('requesting a second code too soon is refused (cooldown)', async () => {
  const userId = newUserId();
  await issue(userId);
  await assert.rejects(
    createOtp({ userId, phone: '+21600000099', purpose: PURPOSE }, { send: fakeSender().send }),
    rejectsWith('OTP_COOLDOWN')
  );
});

test('a new code invalidates the previous one', async () => {
  const userId = newUserId();
  const oldCode = await issue(userId);
  await OtpCode.collection.updateMany({ user: userId }, { $set: { createdAt: new Date(Date.now() - 120000) } });
  const newCode = await issue(userId);
  await assert.rejects(verifyOtp({ userId, purpose: PURPOSE, code: oldCode }), rejectsWith('OTP_INVALID'));
  assert.equal(await verifyOtp({ userId, purpose: PURPOSE, code: newCode }), true);
});

test('the code is stored only as an HMAC, never in clear', async () => {
  const userId = newUserId();
  const code = await issue(userId);
  const record = await OtpCode.findOne({ user: userId });
  assert.notEqual(record.codeHash, code);
  assert.match(record.codeHash, /^[a-f0-9]{64}$/);
});

test('a code for one purpose cannot be used for another', async () => {
  const userId = newUserId();
  const code = await issue(userId, 'phone_verification');
  await assert.rejects(verifyOtp({ userId, purpose: 'password_reset', code }), rejectsWith('OTP_INVALID'));
});

test('a code cannot be used by a different user', async () => {
  const owner = newUserId();
  const code = await issue(owner);
  await assert.rejects(verifyOtp({ userId: newUserId(), purpose: PURPOSE, code }), rejectsWith('OTP_INVALID'));
});

test('the Arabic message template is used for Arabic users', async () => {
  const sender = fakeSender();
  await createOtp({ userId: newUserId(), phone: '+21600000099', purpose: PURPOSE, language: 'ar' }, { send: sender.send });
  assert.match(sender.sent[0].text, /وسيلة/);
});

test('if the SMS cannot be sent, no code stays in the database and the error is generic', async () => {
  const userId = newUserId();
  const failing = async () => {
    throw new Error('provider down');
  };
  await assert.rejects(
    createOtp({ userId, phone: '+21600000099', purpose: PURPOSE }, { send: failing }),
    rejectsWith('SMS_UNAVAILABLE')
  );
  assert.equal(await OtpCode.countDocuments({ user: userId }), 0);
});