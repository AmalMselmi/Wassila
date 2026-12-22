import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ORDER_STATUS_VALUES, ORDER_TRANSITIONS } from '../../src/config/market.constants.js';

const FINAL = ['delivered', 'rejected', 'cancelled'];

test('every status has an entry, and final statuses have no way out', () => {
  for (const status of ORDER_STATUS_VALUES) {
    assert.ok(ORDER_TRANSITIONS[status], `missing entry for ${status}`);
  }
  for (const status of FINAL) {
    assert.deepEqual(Object.keys(ORDER_TRANSITIONS[status]), [], `${status} must be final`);
  }
});

test('transitions only lead to known statuses and only name the buyer or the seller', () => {
  for (const [from, targets] of Object.entries(ORDER_TRANSITIONS)) {
    for (const [to, actors] of Object.entries(targets)) {
      assert.ok(ORDER_STATUS_VALUES.includes(to), `${from} -> ${to}: unknown status`);
      assert.ok(actors.length > 0, `${from} -> ${to}: nobody can do it`);
      for (const actor of actors) assert.ok(['buyer', 'seller'].includes(actor), `${from} -> ${to}: ${actor}`);
    }
  }
});

test('an order can never go back to pending', () => {
  for (const targets of Object.values(ORDER_TRANSITIONS)) {
    assert.equal(targets.pending, undefined);
  }
});

test('delivery can only be confirmed by the buyer', () => {
  assert.deepEqual([...ORDER_TRANSITIONS.dispatched.delivered], ['buyer']);
});