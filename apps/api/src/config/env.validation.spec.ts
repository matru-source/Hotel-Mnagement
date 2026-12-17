import configuration from './configuration';
import { envValidationSchema } from './env.validation';

describe('Stage 2 Environment Configuration & Production Guards', () => {
  const baseValidEnv = {
    DATABASE_URL: 'postgresql://postgres:postgres@localhost:5433/hrms_local_db',
    JWT_ACCESS_SECRET: 'local-access-secret-at-least-16-chars',
    JWT_REFRESH_SECRET: 'local-refresh-secret-at-least-16-chars',
  };

  it('rejects ALLOW_UNPAID_ONLINE_BOOKING_HOLDS=true when NODE_ENV=production', () => {
    const { error } = envValidationSchema.validate({
      ...baseValidEnv,
      NODE_ENV: 'production',
      ALLOW_UNPAID_ONLINE_BOOKING_HOLDS: 'true',
    });

    expect(error).toBeDefined();
    expect(error?.message).toContain('ALLOW_UNPAID_ONLINE_BOOKING_HOLDS');
  });

  it('allows ALLOW_UNPAID_ONLINE_BOOKING_HOLDS=false in production', () => {
    const { error, value } = envValidationSchema.validate({
      ...baseValidEnv,
      NODE_ENV: 'production',
      ALLOW_UNPAID_ONLINE_BOOKING_HOLDS: 'false',
    });

    expect(error).toBeUndefined();
    expect(value.ALLOW_UNPAID_ONLINE_BOOKING_HOLDS).toBe('false');
  });

  it('allows ALLOW_UNPAID_ONLINE_BOOKING_HOLDS=true in local development', () => {
    const { error, value } = envValidationSchema.validate({
      ...baseValidEnv,
      NODE_ENV: 'development',
      ALLOW_UNPAID_ONLINE_BOOKING_HOLDS: 'true',
      ONLINE_BOOKING_HOLD_MINUTES: '20',
    });

    expect(error).toBeUndefined();
    expect(value.ALLOW_UNPAID_ONLINE_BOOKING_HOLDS).toBe('true');
    expect(value.ONLINE_BOOKING_HOLD_MINUTES).toBe(20);
  });

  it('forces onlineBooking.allowUnpaidHolds to false in configuration() whenever NODE_ENV=production', () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevFlag = process.env.ALLOW_UNPAID_ONLINE_BOOKING_HOLDS;
    try {
      process.env.NODE_ENV = 'production';
      process.env.ALLOW_UNPAID_ONLINE_BOOKING_HOLDS = 'true';
      const cfg = configuration();
      expect(cfg.onlineBooking.allowUnpaidHolds).toBe(false);

      process.env.NODE_ENV = 'development';
      process.env.ALLOW_UNPAID_ONLINE_BOOKING_HOLDS = 'true';
      const devCfg = configuration();
      expect(devCfg.onlineBooking.allowUnpaidHolds).toBe(true);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      if (prevFlag === undefined) {
        delete process.env.ALLOW_UNPAID_ONLINE_BOOKING_HOLDS;
      } else {
        process.env.ALLOW_UNPAID_ONLINE_BOOKING_HOLDS = prevFlag;
      }
    }
  });
});
