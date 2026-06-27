import Redis from 'ioredis';

/**
 * Singleton ioredis client.
 * Connection URL is read from REDIS_URL env var.
 * Falls back to redis://localhost:6379 for local development.
 */
let redisClient: Redis | null = null;

export function getRedisClient(): Redis {
  if (!redisClient) {
    redisClient = new Redis(process.env['REDIS_URL'] ?? 'redis://localhost:6379', {
      lazyConnect: true,
      maxRetriesPerRequest: 3,
    });

    redisClient.on('error', (err: Error) => {
      console.error('[redis] Client error', err);
    });
  }
  return redisClient;
}

/**
 * Replace the singleton — used in tests to inject a mock client.
 */
export function setRedisClient(client: Redis): void {
  redisClient = client;
}
