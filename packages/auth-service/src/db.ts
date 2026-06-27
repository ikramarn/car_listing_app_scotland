import { Pool } from 'pg';

/**
 * Singleton pg Pool.
 * Reads DATABASE_URL from environment (set via .env or Kubernetes secret).
 */
const pool = new Pool({
  connectionString: process.env['DATABASE_URL'],
  // Keep connections alive in a long-running service
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  max: 10,
});

pool.on('error', (err) => {
  console.error('[db] Unexpected pool error', err);
});

export { pool };
