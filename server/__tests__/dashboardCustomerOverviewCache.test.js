const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createDashboardCustomerOverviewCache } = require('../utils/dashboardCustomerOverviewCache');
const { createDashboardCacheInvalidationMiddleware } = require('../middleware/dashboardCacheInvalidation');

const createMemoryStore = () => {
  let epoch = 0;
  const entries = new Map();
  return {
    async getEpoch() { return epoch; },
    async bumpEpoch() { epoch += 1; return epoch; },
    async getEntry(key, now) {
      const matchingEntries = [...entries.values()]
        .filter((entry) => entry.key === key && entry.expiresAt.getTime() > now)
        .sort((left, right) => right.epoch - left.epoch);
      return matchingEntries[0] || null;
    },
    async setEntry(entry) { entries.set(`${entry.epoch}:${entry.key}`, entry); }
  };
};

const withServer = async (app, run) => {
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
};

const identity = { userId: 'user-1', sessionId: 'session-1', role: 'user', limit: 100, search: '' };

test('customer overview cache respects TTL, user isolation, and epoch invalidation', async () => {
  const store = createMemoryStore();
  let currentTime = 1000;
  let computations = 0;
  const cache = createDashboardCustomerOverviewCache({ store, ttlMs: 100, now: () => currentTime });
  const compute = async () => ({ value: ++computations });

  assert.deepEqual(await cache.getOrCompute(identity, compute), { value: 1 });
  assert.deepEqual(await cache.getOrCompute(identity, compute), { value: 1 });
  assert.deepEqual(await cache.getOrCompute({ ...identity, userId: 'user-2' }, compute), { value: 2 });
  assert.deepEqual(await cache.getOrCompute({ ...identity, role: 'admin' }, compute), { value: 3 });
  assert.deepEqual(await cache.getOrCompute({ ...identity, sessionId: 'session-2' }, compute), { value: 4 });

  currentTime += 101;
  assert.deepEqual(await cache.getOrCompute(identity, compute), { value: 5 });
  await cache.invalidate();
  assert.deepEqual(await cache.getOrCompute(identity, compute), { value: 6 });
  assert.equal(computations, 6);
});

test('concurrent customer overview cache misses share one computation', async () => {
  const cache = createDashboardCustomerOverviewCache({ store: createMemoryStore(), ttlMs: 1000 });
  let computations = 0;
  const compute = async () => {
    computations += 1;
    await new Promise((resolve) => setTimeout(resolve, 15));
    return { value: computations };
  };

  const results = await Promise.all([
    cache.getOrCompute(identity, compute),
    cache.getOrCompute(identity, compute)
  ]);
  assert.deepEqual(results, [{ value: 1 }, { value: 1 }]);
  assert.equal(computations, 1);
});

test('successful writes bump the shared dashboard cache epoch before and after the write', async () => {
  let invalidations = 0;
  const app = express();
  app.use(createDashboardCacheInvalidationMiddleware({
    cache: { async invalidate() { invalidations += 1; } },
    logger: { warn() {} }
  }));
  app.post('/api/invoices', (_req, res) => res.status(201).json({ created: true }));
  app.post('/api/vendors', (_req, res) => res.status(201).json({ created: true }));
  app.post('/api/backups/restore-upload', (_req, res) => res.status(200).json({ restored: true }));
  app.post('/api/failure', (_req, res) => res.status(500).json({ error: true }));

  await withServer(app, async (baseUrl) => {
    const success = await fetch(`${baseUrl}/api/invoices`, { method: 'POST' });
    assert.equal(success.status, 201);
    assert.equal(invalidations, 2);

    const unrelated = await fetch(`${baseUrl}/api/vendors`, { method: 'POST' });
    assert.equal(unrelated.status, 201);
    assert.equal(invalidations, 2);

    const restored = await fetch(`${baseUrl}/api/backups/restore-upload`, { method: 'POST' });
    assert.equal(restored.status, 200);
    assert.equal(invalidations, 4);

    const failure = await fetch(`${baseUrl}/api/failure`, { method: 'POST' });
    assert.equal(failure.status, 500);
    assert.equal(invalidations, 4);
  });
});