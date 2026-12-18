import pg from 'pg';

const { Pool } = pg;

export function getDatabaseUrl() {
  return process.env.DATABASE_URL || 'postgresql://patchwork:patchwork@127.0.0.1:5432/patchwork';
}

export function createPool(connectionString = getDatabaseUrl()) {
  const useSsl =
    process.env.DATABASE_SSL === 'true' ||
    (typeof connectionString === 'string' && connectionString.includes('sslmode=require'));

  return new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    ...(useSsl
      ? {
          ssl: {
            rejectUnauthorized: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED === 'true'
          }
        }
      : {})
  });
}
