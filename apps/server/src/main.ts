import { existsSync } from 'node:fs';
import { Redis } from 'ioredis';
import { loadConfig, type Config } from './config.ts';
import { createPgDatabase, type Database } from './db/database.ts';
import { migrate } from './db/migrate.ts';
import { takeLeadership } from './leadership.ts';
import { createRecords } from './records.ts';
import { createMemoryStore, createRedisStore } from './roomStore.ts';
import { startServer, type RunningServer } from './server.ts';

/** Give up on a save quickly, so that an unreachable Redis cannot hold up a shutdown. */
const REDIS_OPTIONS = { maxRetriesPerRequest: 2, commandTimeout: 3_000 };

const config = loadConfig(process.env);

const redis = config.redisUrl ? new Redis(config.redisUrl, REDIS_OPTIONS) : null;
redis?.on('error', (error) => console.error('Redis connection problem', error));

/** PostgreSQL where one is configured, otherwise a throwaway database inside this process. */
async function openDatabase({ databaseUrl: url, databaseCa: ca }: Config): Promise<Database> {
  if (url) return createPgDatabase({ url, ca });
  const { createPgliteDatabase } = await import('./db/pglite.ts');
  return createPgliteDatabase();
}

const database = await openDatabase(config);
await migrate(database);

// Rooms are read from Redis on starting, so the previous server must have finished writing them.
let markStarted: (server: RunningServer) => void = () => {};
const started = new Promise<RunningServer>((resolve) => (markStarted = resolve));
const leadership = redis && (await takeLeadership(redis, {
  // Asked to go while still starting, the server finishes that first.
  retire: async () => (await started).retire(),
  onDeserted: () => {
    console.error('No other server has taken over; restarting to be of service again');
    process.exit(1);
  },
}));

const server = await startServer({
  port: config.port,
  sessionSecret: config.sessionSecret,
  trustedProxies: config.trustedProxies,
  records: createRecords(database),
  google: config.google,
  store: redis ? createRedisStore(redis) : createMemoryStore(),
  webRoot: existsSync(config.webRoot) ? config.webRoot : undefined,
});
markStarted(server);
console.log(`Listening on port ${server.port}${redis ? '' : ' (rooms are kept in memory only)'}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await server.close();
    await leadership?.release().catch((error: unknown) => console.error('Could not release the leadership', error));
    await database.close();
    await redis?.quit().catch((error: unknown) => console.error('Redis did not close cleanly', error));
    process.exit(0);
  });
}
