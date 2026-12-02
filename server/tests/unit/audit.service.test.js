import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

// Each test file uses its OWN database, because node runs test files in parallel.
const TEST_DB = 'wassila_test_audit';
process.env.MONGODB_URI = process.env.MONGODB_URI.replace(/\/wassila(\?|$)/, `/${TEST_DB}$1`);

const { connectDatabase, disconnectDatabase } = await import('../../src/config/database.js');
const { default: AuditLog } = await import('../../src/models/AuditLog.js');
const { recordAudit, sanitizeDetails } = await import('../../src/audit/audit.service.js');

before(async () => {
  await connectDatabase();
  assert.equal(mongoose.connection.name, TEST_DB, 'tests must use their own test database');
  await AuditLog.collection.deleteMany({});
});

after(async () => {
  if (mongoose.connection.name === TEST_DB) {
    await mongoose.connection.dropDatabase();
  }
  await disconnectDatabase();
});

test('sanitizeDetails removes sensitive keys and non-primitive values', () => {
  const clean = sanitizeDetails({
    password: 'secret',
    refreshToken: 'abc',
    phone: '+21600000001',
    message: 'private text',
    nested: { a: 1 },
    reasonCode: 'abuse',
    count: 3,
    flag: true,
  });
  assert.deepEqual(clean, { reasonCode: 'abuse', count: 3, flag: true });
});

test('sanitizeDetails returns undefined when nothing safe remains', () => {
  assert.equal(sanitizeDetails({ password: 'x' }), undefined);
  assert.equal(sanitizeDetails(null), undefined);
  assert.equal(sanitizeDetails(['a']), undefined);
});

test('recordAudit stores the actor, action, outcome and request id, without secrets', async () => {
  const actorId = new mongoose.Types.ObjectId();
  const req = { user: { _id: actorId, role: 'admin' }, id: 'req-123' };
  await recordAudit({
    req,
    action: 'user.suspend',
    targetType: 'User',
    targetId: new mongoose.Types.ObjectId(),
    outcome: 'success',
    details: { password: 'leak', reasonCode: 'abuse' },
  });

  const entry = await AuditLog.findOne({ action: 'user.suspend' }).lean();
  assert.equal(String(entry.actor), String(actorId));
  assert.equal(entry.actorRole, 'admin');
  assert.equal(entry.outcome, 'success');
  assert.equal(entry.requestId, 'req-123');
  assert.equal(entry.details.password, undefined);
  assert.equal(entry.details.reasonCode, 'abuse');
});

test('recordAudit never throws, even when the entry is invalid', async () => {
  const countBefore = await AuditLog.countDocuments();
  await recordAudit({ action: 'NOT A VALID ACTION', outcome: 'success' });
  assert.equal(await AuditLog.countDocuments(), countBefore);
});

test('the audit log cannot be modified or deleted through the model', async () => {
  await recordAudit({ action: 'user.verify', outcome: 'success' });
  await assert.rejects(AuditLog.updateOne({}, { $set: { outcome: 'failure' } }), /append-only/);
  await assert.rejects(AuditLog.deleteMany({}), /append-only/);

  const entry = await AuditLog.findOne({ action: 'user.verify' });
  entry.outcome = 'failure';
  await assert.rejects(entry.save(), /append-only/);
});