import { Pool } from 'pg';

/**
 * Singleton pg Pool for listing_db.
 * Reads DATABASE_URL from environment (set via .env or Kubernetes secret).
 * Media_Service writes photo rows to listing_db — the same database shared
 * with Listing_Service, as per the design document.
 */
const pool = new Pool({
  connectionString: process.env['DATABASE_URL'],
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  max: 10,
});

pool.on('error', (err) => {
  console.error('[media-service:db] Unexpected pool error', err);
});

export { pool };
