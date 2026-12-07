const mongoose = require('mongoose');

const normalizeIds = (ids) => {
  const unique = new Map();
  for (const id of ids || []) {
    if (!id) continue;
    const normalized = id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(String(id));
    unique.set(normalized.toString(), normalized);
  }
  return [...unique.values()];
};

const sumByClient = async (model, ids, clientField, amountField, extraMatch = {}) => {
  if (!ids.length) return new Map();
  const normalizedIds = normalizeIds(ids);
  const [rows] = await Promise.all([
    model.aggregate([
      {
        $match: {
          ...extraMatch,
          $or: [
            { clientId: { $in: normalizedIds }, clientType: clientField },
            { [clientField === 'Customer' ? 'customerId' : 'vendorId']: { $in: normalizedIds } }
          ]
        }
      },
      {
        $set: {
          normalizedClientId: {
            $ifNull: ['$clientId', `$${clientField === 'Customer' ? 'customerId' : 'vendorId'}`]
          }
        }
      },
      { $match: { normalizedClientId: { $in: normalizedIds } } },
      {
        $group: {
          _id: '$normalizedClientId',
          total: { $sum: { $ifNull: [`$${amountField}`, 0] } }
        }
      }
    ])
  ]);
  return new Map(rows.map((row) => [String(row._id), Number(row.total || 0)]));
};

const getCustomerOutstandingBalances = async ({ customerIds, SaleInvoice, SalePayment, PurchaseInvoice, PurchasePayment }) => {
  const ids = normalizeIds(customerIds);
  const [salesInvoices, purchaseInvoices, salesPayments, purchasePayments] = await Promise.all([
    sumByClient(SaleInvoice, ids, 'Customer', 'totalAmount'),
    sumByClient(PurchaseInvoice, ids, 'Customer', 'totalAmount'),
    sumByClient(SalePayment, ids, 'Customer', 'amount', {
      paymentNumber: { $not: /NAP/i },
      excludeFromOutstanding: { $ne: true }
    }),
    sumByClient(PurchasePayment, ids, 'Customer', 'amount', { excludeFromOutstanding: { $ne: true } })
  ]);

  return new Map(ids.map((id) => {
    const key = id.toString();
    const saleInvoiceAmount = salesInvoices.get(key) || 0;
    const purchaseInvoiceAmount = purchaseInvoices.get(key) || 0;
    const receivedAmount = salesPayments.get(key) || 0;
    const paidAmount = purchasePayments.get(key) || 0;
    const receivableAmount = saleInvoiceAmount - receivedAmount;
    const payableAmount = purchaseInvoiceAmount - paidAmount;
    return [key, {
      totalSaleInvoiceAmount: saleInvoiceAmount,
      totalPurchaseInvoiceAmount: purchaseInvoiceAmount,
      totalReceivedAmount: receivedAmount,
      totalPaidAmount: paidAmount,
      receivableAmount,
      payableAmount,
      totalInvoices: saleInvoiceAmount + purchaseInvoiceAmount,
      totalPayments: receivedAmount + paidAmount,
      outstanding: receivableAmount
    }];
  }));
};

const getVendorOutstandingBalances = async ({ vendorIds, PurchaseInvoice, PurchasePayment, SaleInvoice, SalePayment }) => {
  const ids = normalizeIds(vendorIds);
  const [purchaseInvoices, saleInvoices, purchasePayments, salePayments] = await Promise.all([
    sumByClient(PurchaseInvoice, ids, 'Vendor', 'totalAmount'),
    sumByClient(SaleInvoice, ids, 'Vendor', 'totalAmount'),
    sumByClient(PurchasePayment, ids, 'Vendor', 'amount', { excludeFromOutstanding: { $ne: true } }),
    sumByClient(SalePayment, ids, 'Vendor', 'amount', { excludeFromOutstanding: { $ne: true } })
  ]);

  return new Map(ids.map((id) => {
    const key = id.toString();
    const purchaseInvoiceAmount = purchaseInvoices.get(key) || 0;
    const saleInvoiceAmount = saleInvoices.get(key) || 0;
    const paidAmount = purchasePayments.get(key) || 0;
    const receivedAmount = salePayments.get(key) || 0;
    const payableAmount = purchaseInvoiceAmount - paidAmount;
    const receivableAmount = saleInvoiceAmount - receivedAmount;
    return [key, {
      totalPurchaseInvoiceAmount: purchaseInvoiceAmount,
      totalSaleInvoiceAmount: saleInvoiceAmount,
      totalPaidAmount: paidAmount,
      totalReceivedAmount: receivedAmount,
      payableAmount,
      receivableAmount,
      totalInvoices: purchaseInvoiceAmount + saleInvoiceAmount,
      totalPayments: paidAmount + receivedAmount,
      outstanding: payableAmount - receivableAmount
    }];
  }));
};

module.exports = { getCustomerOutstandingBalances, getVendorOutstandingBalances };
