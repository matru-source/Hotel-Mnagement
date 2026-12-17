import * as Joi from 'joi';

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  PORT: Joi.number().port().optional(),
  API_PORT: Joi.number().port().default(4000),
  CORS_ORIGINS: Joi.string().default('http://localhost:3000'),
  DATABASE_URL: Joi.string().required(),
  REDIS_URL: Joi.string().default('redis://localhost:6379'),
  REDIS_ENABLED: Joi.string().valid('true', 'false').default('true'),
  JWT_ACCESS_SECRET: Joi.string().min(16).required(),
  JWT_REFRESH_SECRET: Joi.string().min(16).required(),
  JWT_ACCESS_EXPIRES_IN: Joi.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN_DAYS: Joi.number().integer().min(1).max(90).default(7),
  ONLINE_BOOKING_HOLD_MINUTES: Joi.number().integer().min(5).max(120).default(15),
  ALLOW_UNPAID_ONLINE_BOOKING_HOLDS: Joi.when('NODE_ENV', {
    is: 'production',
    then: Joi.string()
      .valid('false')
      .default('false')
      .messages({
        'any.only':
          'ALLOW_UNPAID_ONLINE_BOOKING_HOLDS cannot be enabled when NODE_ENV=production',
      }),
    otherwise: Joi.string().valid('true', 'false').default('false'),
  }),
  PAYMENT_GATEWAY_PROVIDER: Joi.string().allow('').optional(),
  PAYMENT_GATEWAY_KEY_ID: Joi.string().allow('').optional(),
  PAYMENT_GATEWAY_KEY_SECRET: Joi.string().allow('').optional(),
  PAYMENT_GATEWAY_WEBHOOK_SECRET: Joi.string().allow('').optional(),
});
