import type { Redis } from 'ioredis';

/** Keeps rooms across restarts. The running server holds the authoritative copy in memory. */
export interface RoomStore {
  save(code: string, room: string): Promise<void>;
  remove(code: string): Promise<void>;
  loadAll(): Promise<string[]>;
  /** Finished matches that have not reached the database yet. */
  saveMatch(id: string, match: string): Promise<void>;
  removeMatch(id: string): Promise<void>;
  loadMatches(): Promise<string[]>;
}

export function createMemoryStore(): RoomStore {
  const rooms = new Map<string, string>();
  const matches = new Map<string, string>();
  return {
    save: async (code, room) => void rooms.set(code, room),
    remove: async (code) => void rooms.delete(code),
    loadAll: async () => [...rooms.values()],
    saveMatch: async (id, match) => void matches.set(id, match),
    removeMatch: async (id) => void matches.delete(id),
    loadMatches: async () => [...matches.values()],
  };
}

const ROOM_PREFIX = 'xiangqi:room:';
const MATCH_PREFIX = 'xiangqi:unrecorded:';
/** Only a safety net: the server removes rooms itself. */
const EXPIRY_SECONDS = 24 * 60 * 60;

export function createRedisStore(redis: Redis): RoomStore {
  const loadEverything = async (prefix: string): Promise<string[]> => {
    const keys = new Set<string>();
    for await (const batch of redis.scanStream({ match: `${prefix}*`, count: 200 })) {
      for (const key of batch as string[]) keys.add(key);
    }
    if (keys.size === 0) return [];
    const values = await redis.mget([...keys]);
    return values.filter((value) => value !== null);
  };

  return {
    save: async (code, room) => void (await redis.set(ROOM_PREFIX + code, room, 'EX', EXPIRY_SECONDS)),
    remove: async (code) => void (await redis.del(ROOM_PREFIX + code)),
    loadAll: () => loadEverything(ROOM_PREFIX),
    saveMatch: async (id, match) => void (await redis.set(MATCH_PREFIX + id, match)),
    removeMatch: async (id) => void (await redis.del(MATCH_PREFIX + id)),
    loadMatches: () => loadEverything(MATCH_PREFIX),
  };
}
