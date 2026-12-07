const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const mongoose = require('mongoose');
const { performance } = require('node:perf_hooks');
const Customer = require('../models/Customer');
const SaleInvoice = require('../models/SaleInvoice');
const SalePayment = require('../models/SalePayment');
const DashboardCustomerOverviewCache = require('../models/DashboardCustomerOverviewCache');
const DashboardCacheEpoch = require('../models/DashboardCacheEpoch');
const dashboardRouter = require('../routes/dashboard');

const withServer = async (router, run, configureApp = () => {}) => {
  const app = express();
  configureApp(app);
  app.use('/api/dashboard', router);
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
};

test('customer overview batches invoice and payment totals without changing its response', async () => {
  const customers = [
    {
      _id: new mongoose.Types.ObjectId(), id: 'C-1', firstName: 'Alex', lastName: 'North',
      customerName: 'Alex North', companyName: 'North', contactNumber: '100', email: 'alex@example.com',
      address: '1 Main St', shippingAddress: '2 Main St', note: 'Primary', createdAt: new Date('2026-01-02')
    },
    {
      _id: new mongoose.Types.ObjectId(), id: 'C-2', firstName: 'Sam', lastName: 'South',
      customerName: 'Sam South', companyName: 'South', contactNumber: '200', email: 'sam@example.com',
      address: '3 Main St', shippingAddress: '4 Main St', note: 'Secondary', createdAt: new Date('2026-01-01')
    }
  ];
  const originalFind = Customer.find;
  const originalInvoiceAggregate = SaleInvoice.aggregate;
  const originalPaymentAggregate = SalePayment.aggregate;
  const aggregateCalls = [];

  Customer.find = () => ({
    sort() { return this; },
    limit() { return this; },
    select() { return this; },
    async lean() { return customers; }
  });
  SaleInvoice.aggregate = async (pipeline) => {
    aggregateCalls.push({ model: 'invoice', pipeline });
    return [
      { _id: customers[0]._id, totalAmount: 120 },
      { _id: customers[1]._id, totalAmount: 80 }
    ];
  };
  SalePayment.aggregate = async (pipeline) => {
    aggregateCalls.push({ model: 'payment', pipeline });
    return [
      { _id: customers[0]._id, totalAmount: 20 },
      { _id: customers[1]._id, totalAmount: 10 }
    ];
  };

  try {
    await withServer(dashboardRouter, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/dashboard/customer-overview`);
      assert.equal(response.status, 200);
      const result = await response.json();
      assert.equal(aggregateCalls.length, 2);
      assert.ok(aggregateCalls.every(({ pipeline }) => pipeline.some((stage) => stage.$group)));
      assert.deepEqual(result.customers.map(({ pendingAmount }) => pendingAmount), [100, 70]);
      assert.deepEqual(Object.keys(result.customers[0]), [
        'customerId', 'pendingAmount', 'totalSaleInvoiceAmount', 'totalReceivedAmount',
        'receivableAmount', 'id', 'firstName', 'lastName', 'customerName', 'companyName',
        'contactNumber', 'email', 'address', 'shippingAddress', 'note', 'createdAt'
      ]);
      assert.deepEqual(aggregateCalls[1].pipeline[0].$match.paymentNumber, { $not: /NAP/i });
      assert.deepEqual(aggregateCalls[1].pipeline[0].$match.excludeFromOutstanding, { $ne: true });
    });
  } finally {
    Customer.find = originalFind;
    SaleInvoice.aggregate = originalInvoiceAggregate;
    SalePayment.aggregate = originalPaymentAggregate;
  }
});

test('customer overview cache hit skips customer and transaction queries', async () => {
  const cachedResult = {
    customers: [{ customerId: 'customer-1', pendingAmount: 25, totalSaleInvoiceAmount: 30, totalReceivedAmount: 5 }]
  };
  const originalCustomerFind = Customer.find;
  const originalCacheFindOne = DashboardCustomerOverviewCache.findOne;
  const originalEpochFindById = DashboardCacheEpoch.findById;
  const previousCacheDisabled = global._dashboardCustomerOverviewCacheDisabled;

  global._dashboardCustomerOverviewCacheDisabled = false;
  Customer.find = () => {
    throw new Error('Customer query should be skipped on a cache hit');
  };
  DashboardCacheEpoch.findById = () => ({
    select() { return this; },
    async lean() { return { version: 7 }; }
  });
  DashboardCustomerOverviewCache.findOne = () => ({
    sort() { return this; },
    async lean() { return { epoch: 7, body: JSON.stringify(cachedResult) }; }
  });

  try {
    await withServer(dashboardRouter, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/dashboard/customer-overview`);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), cachedResult);
    }, (app) => {
      app.use((req, _res, next) => {
        req.auth = { userId: 'user-1', sessionId: 'session-1', role: 'user' };
        next();
      });
    });
  } finally {
    Customer.find = originalCustomerFind;
    DashboardCustomerOverviewCache.findOne = originalCacheFindOne;
    DashboardCacheEpoch.findById = originalEpochFindById;
    if (previousCacheDisabled === undefined) delete global._dashboardCustomerOverviewCacheDisabled;
    else global._dashboardCustomerOverviewCacheDisabled = previousCacheDisabled;
  }
});

test('customer overview benchmark reduces N+1 round trips for 100 customers', async () => {
  const customers = Array.from({ length: 100 }, (_, index) => ({
    _id: new mongoose.Types.ObjectId(),
    id: `C-${index}`,
    createdAt: new Date(2026, 0, 1 + index)
  }));
  const originalFind = Customer.find;
  const originalInvoiceAggregate = SaleInvoice.aggregate;
  const originalPaymentAggregate = SalePayment.aggregate;
  let aggregateCalls = 0;
  const simulatedDatabaseRoundTrip = () => new Promise((resolve) => setTimeout(resolve, 2));

  Customer.find = () => ({
    sort() { return this; },
    limit() { return this; },
    select() { return this; },
    async lean() { return customers; }
  });
  SaleInvoice.aggregate = async () => {
    aggregateCalls += 1;
    await simulatedDatabaseRoundTrip();
    return [];
  };
  SalePayment.aggregate = SaleInvoice.aggregate;

  try {
    const baselineStart = performance.now();
    for (let customerIndex = 0; customerIndex < customers.length; customerIndex += 1) {
      await Promise.all([simulatedDatabaseRoundTrip(), simulatedDatabaseRoundTrip()]);
    }
    const baselineMs = performance.now() - baselineStart;

    const optimizedStart = performance.now();
    await withServer(dashboardRouter, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/dashboard/customer-overview`);
      assert.equal(response.status, 200);
      assert.equal((await response.json()).customers.length, customers.length);
    });
    const optimizedMs = performance.now() - optimizedStart;

    assert.equal(aggregateCalls, 2);
    console.info(
      `[dashboard/customer-overview] controlled 100-customer benchmark: ` +
      `baseline 200 aggregates/${baselineMs.toFixed(1)} ms; ` +
      `optimized ${aggregateCalls} aggregates/${optimizedMs.toFixed(1)} ms`
    );
  } finally {
    Customer.find = originalFind;
    SaleInvoice.aggregate = originalInvoiceAggregate;
    SalePayment.aggregate = originalPaymentAggregate;
  }
});