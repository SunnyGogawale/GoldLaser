const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateInvoiceTotal, normalizeInvoiceValue } = require('../routes/invoices');

test('normalizeInvoiceValue keeps memo entries with title, description, and memo items intact', () => {
  const normalized = normalizeInvoiceValue('memos', [
    {
      id: 'memo-1',
      title: 'Follow-up',
      description: 'Call customer tomorrow',
      createdAt: '2026-08-29T10:00:00.000Z',
      memoItems: [
        { product: 'Ring', description: 'Repair fee', quantity: 2, rate: 500, amount: -1000 }
      ]
    }
  ]);

  assert.deepEqual(normalized, [{
    id: 'memo-1',
    title: 'Follow-up',
    description: 'Call customer tomorrow',
    createdAt: '2026-08-29T10:00:00.000Z',
    memoItems: [{
      product: 'Ring',
      description: 'Repair fee',
      quantity: 2,
      rate: 500,
      amount: -1000
    }]
  }]);
});

test('calculateInvoiceTotal uses only the supplied main invoice items', () => {
  const mainItems = [{ product: 'Ring', amount: 125 }];

  assert.equal(calculateInvoiceTotal(mainItems), 125);
});

test('normalizing an item with quantity and rate derives its amount when none is entered', () => {
  const [item] = normalizeInvoiceValue('items', [{
    product: 'Ring',
    description: 'Gold band',
    quantity: 2,
    rate: 50
  }]);

  assert.equal(item.amount, 100);
  assert.equal(calculateInvoiceTotal([item]), 100);
});
