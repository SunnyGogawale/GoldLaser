const createDashboardCacheInvalidationMiddleware = ({ cache, logger = console } = {}) => async (req, res, next) => {
  if (!cache || req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (global._dashboardCustomerOverviewCacheDisabled) return next();

  const pathname = String(req.originalUrl || req.url || '').split('?')[0];
  const affectsCustomerOverview = /^\/api\/(?:customers|invoices|payments)(?:\/|$)/.test(pathname) || (
    req.method === 'POST' && /^\/api\/backups\/restore(?:-upload)?$/.test(pathname)
  );
  if (!affectsCustomerOverview) return next();

  try {
    await cache.invalidate();
  } catch (error) {
    logger.warn('Dashboard cache pre-invalidation failed', error.name || 'Error');
  }

  const originalEnd = res.end;
  let invalidated = false;
  res.end = function (...args) {
    if (invalidated || res.statusCode < 200 || res.statusCode >= 300) {
      return originalEnd.apply(this, args);
    }
    invalidated = true;
    Promise.resolve(cache.invalidate())
      .catch((error) => logger.warn('Dashboard cache invalidation failed', error.name || 'Error'))
      .finally(() => originalEnd.apply(this, args));
    return this;
  };
  return next();
};

module.exports = { createDashboardCacheInvalidationMiddleware };