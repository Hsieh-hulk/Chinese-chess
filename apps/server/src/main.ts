import { existsSync } from 'node:fs';
import { Redis } from 'ioredis';
import { loadConfig } from './config.ts';
import { createMemoryStore, createRedisStore } from './roomStore.ts';
import { startServer } from './server.ts';

/** Give up on a save quickly, so that an unreachable Redis cannot hold up a shutdown. */
const REDIS_OPTIONS = { maxRetriesPerRequest: 2, commandTimeout: 3_000 };

const config = loadConfig(process.env);

const redis = config.redisUrl ? new Redis(config.redisUrl, REDIS_OPTIONS) : null;
redis?.on('error', (error) => console.error('Redis connection problem', error));

const server = await startServer({
  port: config.port,
  sessionSecret: config.sessionSecret,
  trustedProxies: config.trustedProxies,
  store: redis ? createRedisStore(redis) : createMemoryStore(),
  webRoot: existsSync(config.webRoot) ? config.webRoot : undefined,
});
console.log(`Listening on port ${server.port}${redis ? '' : ' (rooms are kept in memory only)'}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await server.close();
    await redis?.quit();
    process.exit(0);
  });
}
