import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isOwner, assertOwner, assertOwnerOrAdmin } from '../../src/policies/ownership.js';

const member = { _id: 'a'.repeat(24), role: 'member' };
const other = { _id: 'b'.repeat(24), role: 'member' };
const admin = { _id: 'c'.repeat(24), role: 'admin' };

test('isOwner compares ids from strings, objects and missing values', () => {
  assert.equal(isOwner(member, member._id), true);
  assert.equal(isOwner(member, { _id: member._id }), true);
  assert.equal(isOwner(member, other._id), false);
  assert.equal(isOwner(member, undefined), false);
  assert.equal(isOwner(null, member._id), false);
});

test('assertOwner answers 404 (not 403) for someone else’s resource', () => {
  assert.doesNotThrow(() => assertOwner(member, member._id));
  assert.throws(
    () => assertOwner(member, other._id),
    (err) => err.statusCode === 404 && err.code === 'NOT_FOUND'
  );
});

test('assertOwnerOrAdmin lets the owner or an administrator through, and nobody else', () => {
  assert.doesNotThrow(() => assertOwnerOrAdmin(member, member._id));
  assert.doesNotThrow(() => assertOwnerOrAdmin(admin, member._id));
  assert.throws(() => assertOwnerOrAdmin(other, member._id), (err) => err.statusCode === 404);
});