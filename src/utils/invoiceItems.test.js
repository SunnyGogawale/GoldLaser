import test from 'node:test'
import assert from 'node:assert/strict'

import { moveInvoiceItemToMemo, moveMemoItemToInvoice } from './invoiceItems.js'

test('moving an invoice item to a memo removes it from billable items and preserves its fields', () => {
  const item = { product: 'Gold Ring', quantity: 2, rate: 50, amount: 100, description: 'Custom order' }
  const result = moveInvoiceItemToMemo(
    [item],
    [{ title: 'Memo', memoItems: [] }],
    0
  )

  assert.deepEqual(result.items, [])
  assert.deepEqual(result.memos[0].memoItems, [item])
});

test('moving the last memo item back to invoice items preserves details and removes the empty memo section', () => {
  const item = { product: 'Gold Ring', quantity: 2, rate: 50, amount: 100, description: 'Custom order' }
  const result = moveMemoItemToInvoice(
    [],
    [{ title: 'Memo', memoItems: [item] }],
    0,
    0
  )

  assert.deepEqual(result.items, [item])
  assert.deepEqual(result.memos, [])
})

test('moving an item without a memo section leaves invoice data unchanged', () => {
  const items = [{ product: 'Gold Ring', amount: 100 }]
  const result = moveInvoiceItemToMemo(items, [], 0)

  assert.deepEqual(result, { items, memos: [] })
})
