const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  ARRIVED_AUTO_COMPLETE_MS,
  isArrivedAutoCompleteDue,
} = require('../lib/arrivedAutoComplete.js');

test('arrived incident auto-completes only after 30 minutes from arrivedAt', () => {
  const arrivedMs = 1_700_000_000_000;
  const arrivedAt = { toMillis: () => arrivedMs };
  assert.equal(ARRIVED_AUTO_COMPLETE_MS, 30 * 60 * 1000);
  assert.equal(
    isArrivedAutoCompleteDue({ status: 'arrived', arrivedAt }, arrivedMs + 29 * 60 * 1000),
    false,
  );
  assert.equal(
    isArrivedAutoCompleteDue({ status: 'arrived', arrivedAt }, arrivedMs + 30 * 60 * 1000),
    true,
  );
  assert.equal(
    isArrivedAutoCompleteDue({ status: 'accepted', arrivedAt }, arrivedMs + 45 * 60 * 1000),
    false,
  );
  assert.equal(isArrivedAutoCompleteDue({ status: 'arrived' }, arrivedMs + 45 * 60 * 1000), false);
});
