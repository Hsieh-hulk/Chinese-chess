import type { Redis } from 'ioredis';

/** Keeps rooms across restarts. The running server holds the authoritative copy in memory. */
export interface RoomStore {
  save(code: string, room: string): Promise<void>;
  remove(code: string): Promise<void>;
  loadAll(): Promise<string[]>;
}

export function createMemoryStore(): RoomStore {
  const rooms = new Map<string, string>();
  return {
    save: async (code, room) => void rooms.set(code, room),
    remove: async (code) => void rooms.delete(code),
    loadAll: async () => [...rooms.values()],
  };
}

const PREFIX = 'xiangqi:room:';
/** Only a safety net: the server removes rooms itself. */
const EXPIRY_SECONDS = 24 * 60 * 60;

export function createRedisStore(redis: Redis): RoomStore {
  const keyOf = (code: string) => PREFIX + code;
  return {
    save: async (code, room) => void (await redis.set(keyOf(code), room, 'EX', EXPIRY_SECONDS)),
    remove: async (code) => void (await redis.del(keyOf(code))),
    loadAll: async () => {
      const keys = new Set<string>();
      for await (const batch of redis.scanStream({ match: `${PREFIX}*`, count: 200 })) {
        for (const key of batch as string[]) keys.add(key);
      }
      if (keys.size === 0) return [];
      const rooms = await redis.mget([...keys]);
      return rooms.filter((room) => room !== null);
    },
  };
}
