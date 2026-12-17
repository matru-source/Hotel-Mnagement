process.env.NODE_ENV = 'test';
process.env.SKIP_DB_CONNECT = 'true';
process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
process.env.REDIS_ENABLED = 'false';
process.env.JWT_ACCESS_SECRET = 'e2e-test-access-secret-value-123456';
process.env.JWT_REFRESH_SECRET = 'e2e-test-refresh-secret-value-123456';
