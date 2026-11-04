const test = require('node:test');
const assert = require('node:assert/strict');
const {
  calculateInvoiceTotal,
  hasInvoiceItemContent,
  normalizeInvoiceValue
} = require('../routes/purchaseInvoices');

test('purchase invoice normalization preserves memo item details without counting them in totals', () => {
  const items = normalizeInvoiceValue('items', [{ product: 'Main', amount: 125 }]);
  const memos = normalizeInvoiceValue('memos', [{
    id: 'memo-1',
    memoItems: [{
      product: 'Memo product',
      description: 'Memo description',
      quantity: 2,
      rate: 50,
      amount: 100
    }]
  }]);

  assert.equal(calculateInvoiceTotal(items), 125);
  assert.deepEqual(memos[0].memoItems[0], {
    product: 'Memo product',
    description: 'Memo description',
    quantity: 2,
    rate: 50,
    amount: 100
  });
});

test('memo-only invoices accept populated memo rows but discard the blank main-item placeholder', () => {
  const mainItems = normalizeInvoiceValue('items', [
    { product: '', description: '', amount: 0 }
  ]).filter(hasInvoiceItemContent);
  const memoItems = normalizeInvoiceValue('memos', [{
    id: 'memo-1',
    memoItems: [{ product: 'Sample', description: 'For reference', amount: 0 }]
  }]);

  assert.equal(mainItems.length, 0);
  assert.equal(memoItems.some((memo) => memo.memoItems.some(hasInvoiceItemContent)), true);
  assert.equal(calculateInvoiceTotal(mainItems), 0);
});

test('purchase invoice item normalization derives amount from quantity and rate', () => {
  const [item] = normalizeInvoiceValue('items', [{
    product: 'Unit item',
    description: 'Calculated amount',
    quantity: 3,
    rate: 20
  }]);

  assert.equal(item.amount, 60);
  assert.equal(calculateInvoiceTotal([item]), 60);
});
