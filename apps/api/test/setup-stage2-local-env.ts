import * as fs from 'fs';
import * as path from 'path';
import * as dotenv from 'dotenv';

// Strictly load ONLY .env.local so Neon production (.env) or hrms-test are NEVER used
const envLocalPath = path.resolve(__dirname, '../../../.env.local');
if (!fs.existsSync(envLocalPath)) {
  throw new Error(`.env.local not found at ${envLocalPath}; aborting local DB integration tests`);
}

const parsed = dotenv.parse(fs.readFileSync(envLocalPath, 'utf8'));

function assertLocalHrmsUrl(name: 'DATABASE_URL' | 'DIRECT_URL', value: string | undefined): string {
  if (!value) {
    throw new Error(`${name} is missing in .env.local`);
  }
  const url = new URL(value);
  const host = url.hostname.toLowerCase();
  const port = url.port;
  const dbName = url.pathname.replace(/^\//, '');
  if ((host !== 'localhost' && host !== '127.0.0.1') || port !== '5433' || dbName !== 'hrms_local_db') {
    throw new Error(
      `SAFETY ABORT: ${name} in .env.local must point exclusively to localhost:5433/hrms_local_db (got host=${host}, port=${port}, db=${dbName})`,
    );
  }
  return value;
}

const dbUrl = assertLocalHrmsUrl('DATABASE_URL', parsed.DATABASE_URL);
const directUrl = assertLocalHrmsUrl('DIRECT_URL', parsed.DIRECT_URL);

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = dbUrl;
process.env.DIRECT_URL = directUrl;
delete process.env.TEST_DATABASE_URL;
process.env.REDIS_ENABLED = 'false';
process.env.SKIP_DB_CONNECT = 'false';
process.env.ALLOW_UNPAID_ONLINE_BOOKING_HOLDS = 'true';
process.env.ONLINE_BOOKING_HOLD_MINUTES = '15';
process.env.JWT_ACCESS_SECRET = parsed.JWT_ACCESS_SECRET || 'local-dev-jwt-access-secret-123456';
process.env.JWT_REFRESH_SECRET = parsed.JWT_REFRESH_SECRET || 'local-dev-jwt-refresh-secret-123456';
