import Redis from 'ioredis';

/**
 * Singleton ioredis client for Listing_Service.
 * Connection URL is read from REDIS_URL env var.
 * Falls back to redis://localhost:6379 for local development.
 */
let client: Redis | null = null;

export function getRedisClient(): Redis {
  if (!client) {
    client = new Redis(process.env['REDIS_URL'] ?? 'redis://localhost:6379', {
      lazyConnect: true,
      maxRetriesPerRequest: 3,
    });

    client.on('error', (err: Error) => {
      console.error('[redis] Listing_Service client error', err);
    });
  }
  return client;
}

/**
 * Replace the singleton — used in tests to inject a mock client.
 */
export function setRedisClient(r: Redis): void {
  client = r;
}
