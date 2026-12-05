const parseAllowedOrigins = (value = '') =>
  String(value || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

const LOCAL_DEV_ORIGIN_PATTERN = /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+)(:\d+)?$/i;

const buildCorsOptions = (env = process.env) => {
  const configured = parseAllowedOrigins(env.CORS_ORIGINS || env.CORS_ORIGIN || '');
  const isProduction = env.NODE_ENV === 'production';

  return {
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      if (configured.includes('*')) return callback(null, true);
      if (configured.length > 0) {
        return callback(null, configured.includes(origin));
      }
      if (!isProduction || LOCAL_DEV_ORIGIN_PATTERN.test(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Origin not allowed by CORS'));
    },
    credentials: true
  };
};

module.exports = { buildCorsOptions, parseAllowedOrigins };
