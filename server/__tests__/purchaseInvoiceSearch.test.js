const test = require('node:test');
const assert = require('node:assert/strict');
const { matchesInvoiceSearch } = require('../routes/purchaseInvoices');

test('matches partial invoice text without requiring an exact field value', () => {
  assert.equal(matchesInvoiceSearch(['PUR-2026-00123'], ['2026', '123']), true);
});

test('matches each keyword across different invoice fields', () => {
  assert.equal(matchesInvoiceSearch(['PUR-00123', 'Acme Gold'], ['00123', 'acme']), true);
});

test('requires every keyword to match', () => {
  assert.equal(matchesInvoiceSearch(['PUR-00123', 'Acme Gold'], ['00123', 'unrelated']), false);
});

test('matches search case-insensitively', () => {
  assert.equal(matchesInvoiceSearch(['Acme Gold'], ['ACME', 'gold']), true);
});
