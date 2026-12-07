const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const { sanitizeErrorMessage, sendErrorResponse } = require('./utils/errorHandler');
const { buildMongoConnectionOptions, getMongoReconnectDelay } = require('./config/mongoConnection');
const { attachMongoMonitoring, stopMongoMonitoring } = require('./utils/mongoMonitoring');
const { parseTrustProxySetting } = require('./config/trustProxy');
const { ApiRegistry, instrumentApiRegistrations } = require('./utils/apiRegistry');
const { startSharedActivityStream, stopSharedActivityStream } = require('./utils/rateLimitTelemetry');
const { requireApiAuth } = require('./middleware/auth');
const { createDashboardCacheInvalidationMiddleware } = require('./middleware/dashboardCacheInvalidation');
const { dashboardCustomerOverviewCache } = require('./utils/dashboardCustomerOverviewCache');
const { securityHeaders } = require('./middleware/securityHeaders');
const { buildCorsOptions } = require('./config/corsOptions');

const app = express();
const REQUEST_BODY_LIMIT = '200mb';
const backupRoutes = require('./routes/backups');
const { createRateLimitMiddleware } = require('./middleware/apiRateLimiter');
const apiRegistry = new ApiRegistry();
instrumentApiRegistrations(app, apiRegistry);

// Middleware
app.disable('x-powered-by');
app.use(securityHeaders);
app.use(cors(buildCorsOptions()));

app.use((req, res, next) => {
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (body && typeof body === 'object' && typeof body.message === 'string') {
      const statusCode = typeof res.statusCode === 'number' ? res.statusCode : 500;
      const shouldSanitize = statusCode >= 500 || /at\s+|\/Users\//.test(body.message) || /\/Applications\//.test(body.message) || /mongodb|mongoose|mongo|e11000|duplicate key|collection/i.test(body.message);
      const safeMessage = sanitizeErrorMessage(body.message, 'Something went wrong. Please try again later.');

      if (shouldSanitize && body.message !== safeMessage) {
        console.error(`[${req.method} ${req.path}]`, body.message);
      }

      return originalJson({ ...body, message: shouldSanitize ? safeMessage : body.message });
    }
    return originalJson(body);
  };
  next();
});

const trustProxySetting = parseTrustProxySetting(process.env.TRUST_PROXY);
if (trustProxySetting !== undefined) app.set('trust proxy', trustProxySetting);
app.use('/api', createRateLimitMiddleware({ registry: apiRegistry }));
app.use(express.json({ limit: REQUEST_BODY_LIMIT }));
app.use(express.urlencoded({ extended: true, limit: REQUEST_BODY_LIMIT }));

// Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api', requireApiAuth);
app.use('/api', createDashboardCacheInvalidationMiddleware({ cache: dashboardCustomerOverviewCache }));
app.use('/api/company-settings', require('./routes/companySettings'));
app.use('/api/customers', require('./routes/customers'));
app.use('/api/customer-custom-fields', require('./routes/customerCustomFields'));
app.use('/api/vendors', require('./routes/vendors'));
app.use('/api/products', require('./routes/products'));
app.use('/api/vendor-custom-fields', require('./routes/vendorCustomFields'));
app.use('/api/invoices', require('./routes/invoices'));
app.use('/api/payments', require('./routes/payments'));
app.use('/api/purchase-invoices', require('./routes/purchaseInvoices'));
app.use('/api/purchase-payments', require('./routes/purchasePayments'));
app.use('/api/reports', require('./routes/reports'));
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/users', require('./routes/users'));
app.use('/api/admin/load-balancing', require('./routes/loadBalancing'));
app.use('/api/admin', require('./routes/rateLimitActivities').createRateLimitActivitiesRouter({ registry: apiRegistry }));
app.use('/api/backups', backupRoutes);
app.get('/api/health', (req, res) => {
  const connected = mongoose.connection.readyState === 1;
  return res.status(connected ? 200 : 503).json({ status: connected ? 'ok' : 'unavailable' });
});
app.use('/api', (req, res) => {
  res.status(404).json({ message: `API route not found: ${req.method} ${req.path}` });
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status || err.statusCode || 500;
  if (status >= 500) {
    return sendErrorResponse(res, err, 'Something went wrong. Please try again later.', status, 'unhandled');
  }
  return res.status(status).json({ message: sanitizeErrorMessage(err.message || 'Request failed', 'Request failed') });
});

// MongoDB Connection
const PORT = process.env.PORT || 5000;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/goldflow';

let cached = global._mongoose;
if (!cached) {
  cached = global._mongoose = { conn: null, promise: null, retryCount: 0, reconnectTimer: null };
}
cached.retryCount ??= 0;
cached.reconnectTimer ??= null;

const scheduleReconnect = () => {
  if (require.main !== module || cached.reconnectTimer) return;
  const delay = getMongoReconnectDelay(cached.retryCount++);
  cached.reconnectTimer = setTimeout(() => {
    cached.reconnectTimer = null;
    connectToDatabase().catch((error) => {
      console.error('MongoDB reconnect attempt failed', error.name, error.code || '');
    });
  }, delay);
  cached.reconnectTimer.unref?.();
};

const connectToDatabase = async () => {
  if (cached.conn) return cached.conn;
  if (!cached.promise) {
    cached.promise = mongoose.connect(MONGODB_URI, buildMongoConnectionOptions())
      .then(async (connection) => {
        try {
          await Promise.all([
            require('./models/DashboardCustomerOverviewCache').createIndexes(),
            require('./models/DashboardCacheEpoch').createIndexes()
          ]);
          global._dashboardCustomerOverviewCacheDisabled = false;
        } catch (error) {
          global._dashboardCustomerOverviewCacheDisabled = true;
          console.warn('Dashboard cache indexes could not be initialized', error.name || 'Error');
        }
        cached.conn = connection;
        cached.retryCount = 0;
        attachMongoMonitoring(mongoose.connection, buildMongoConnectionOptions());
        startSharedActivityStream();
        return connection;
      })
      .catch((error) => {
        cached.promise = null;
        cached.conn = null;
        scheduleReconnect();
        throw error;
      });
  }
  cached.conn = await cached.promise;
  return cached.conn;
};

if (require.main === module) {
  if (!process.env.JWT_SECRET) {
    console.warn('WARNING: JWT_SECRET is not set. Authentication endpoints will reject requests.');
  }
  const server = app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
  const shutdown = async (signal) => {
    console.log(`Received ${signal}; shutting down`);
    if (cached.reconnectTimer) clearTimeout(cached.reconnectTimer);
    cached.reconnectTimer = null;
    await stopMongoMonitoring();
    await stopSharedActivityStream();
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
  };
  if (!global._goldFlowShutdownHandlersAttached) {
    global._goldFlowShutdownHandlersAttached = true;
    process.once('SIGTERM', () => shutdown('SIGTERM'));
    process.once('SIGINT', () => shutdown('SIGINT'));
  }
  connectToDatabase()
    .then(async () => {
      console.log('Connected to MongoDB');
      backupRoutes.startBackupScheduler?.();
      try {
        const Payment = require('./models/SalePayment');
        await Payment.updateMany(
          { unappliedAmount: { $exists: true } },
          { $unset: { unappliedAmount: '' } }
        );
      } catch (err) {
        console.error('Could not cleanup unappliedAmount field', err);
      }
    })
    .catch(err => console.error('Could not connect to MongoDB', err));
}

module.exports = { app, apiRegistry, connectToDatabase, parseTrustProxySetting };
