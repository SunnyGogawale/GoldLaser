const test = require('node:test');
const assert = require('node:assert/strict');
const { matchesPaymentSearch } = require('../routes/purchasePayments');

test('matches partial payment text without requiring an exact field value', () => {
  assert.equal(matchesPaymentSearch(['PUR-PAY-2026-00123'], ['2026', '123']), true);
});

test('matches each keyword across different payment fields', () => {
  assert.equal(matchesPaymentSearch(['PUR-PAY-00123', 'Acme Gold'], ['00123', 'acme']), true);
});

test('requires every keyword to match', () => {
  assert.equal(matchesPaymentSearch(['PUR-PAY-00123', 'Acme Gold'], ['00123', 'unrelated']), false);
});

test('matches search case-insensitively', () => {
  assert.equal(matchesPaymentSearch(['Acme Gold'], ['ACME', 'gold']), true);
});
