export default () => ({
  nodeEnv: process.env.NODE_ENV || 'development',
  // Port precedence: hosting platform PORT -> explicit API_PORT -> default 4000
  port: parseInt(process.env.PORT || process.env.API_PORT || '4000', 10),
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:3000')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  database: {
    url: process.env.DATABASE_URL,
  },
  redis: {
    url: process.env.REDIS_URL || 'redis://localhost:6379',
    enabled: process.env.REDIS_ENABLED !== 'false',
  },
  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET,
    refreshSecret: process.env.JWT_REFRESH_SECRET,
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    refreshExpiresInDays: parseInt(process.env.JWT_REFRESH_EXPIRES_IN_DAYS || '7', 10),
  },
  onlineBooking: {
    holdMinutes: parseInt(process.env.ONLINE_BOOKING_HOLD_MINUTES || '15', 10),
    allowUnpaidHolds:
      (process.env.NODE_ENV || 'development') !== 'production' &&
      process.env.ALLOW_UNPAID_ONLINE_BOOKING_HOLDS === 'true',
  },
  paymentGateway: {
    provider: process.env.PAYMENT_GATEWAY_PROVIDER?.trim() || '',
    keyId: process.env.PAYMENT_GATEWAY_KEY_ID?.trim() || '',
    keySecret: process.env.PAYMENT_GATEWAY_KEY_SECRET?.trim() || '',
    webhookSecret: process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET?.trim() || '',
  },
});
