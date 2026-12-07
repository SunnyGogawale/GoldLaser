const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const routes = require('../routes/customers');
const User = require('../models/User');

const makeResponse = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  }
});

const getPostRoute = (path) => routes.stack
  .find((layer) => layer.route?.path === path && layer.route.methods.post)
  ?.route;

test('CSV customer import requires an active admin while normal customer create remains available', async () => {
  const previousSecret = process.env.JWT_SECRET;
  const originalFindById = User.findById;
  const userId = new mongoose.Types.ObjectId();
  process.env.JWT_SECRET = 'customer-csv-import-test-secret';
  const token = jwt.sign({ user: { id: userId.toString() } }, process.env.JWT_SECRET);
  let currentRole = 'user';

  User.findById = () => ({
    select: async () => ({ _id: userId, roll: currentRole, isActive: true })
  });

  try {
    const csvRoute = getPostRoute('/csv-import');
    const normalCreateRoute = getPostRoute('/');
    assert.ok(csvRoute);
    assert.ok(normalCreateRoute);
    assert.equal(csvRoute.stack.length, 2);
    assert.equal(normalCreateRoute.stack.length, 1);

    const userResponse = makeResponse();
    let userNextCalled = false;
    await csvRoute.stack[0].handle(
      { headers: { authorization: `Bearer ${token}` } },
      userResponse,
      () => { userNextCalled = true; }
    );
    assert.equal(userResponse.statusCode, 403);
    assert.equal(userNextCalled, false);

    currentRole = 'admin';
    const adminResponse = makeResponse();
    let adminNextCalled = false;
    await csvRoute.stack[0].handle(
      { headers: { authorization: `Bearer ${token}` } },
      adminResponse,
      () => { adminNextCalled = true; }
    );
    assert.equal(adminResponse.statusCode, 200);
    assert.equal(adminNextCalled, true);
  } finally {
    User.findById = originalFindById;
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});