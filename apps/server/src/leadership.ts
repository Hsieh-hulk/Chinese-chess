import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';

const LEADER = 'xiangqi:leader';
const SUCCESSOR = 'xiangqi:successor';
const BEAT_MS = 1_000;
const CLAIM_SECONDS = 15;
/** Short, so that a server that died while waiting is soon forgotten. */
const SUCCESSOR_SECONDS = 5;
/** How long nobody may be in charge before a retired server gives the alarm. */
const DESERTED_MS = 30_000;

// Comparing and changing in one step, since the claim could expire in between.
const RENEW = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('expire', KEYS[1], ARGV[2]) else return 0 end";
const LET_GO = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const startOf = (id: string): number => Number(id.split('-')[0]);

export interface LeadershipOptions {
  /** Saves everything and stops playing. The claim is kept until this is done. */
  readonly retire: () => Promise<void>;
  /** Called on a retired server when no other has taken over, for example after a failed update. */
  readonly onDeserted: () => void;
}

export interface Leadership {
  release(): Promise<void>;
}

/**
 * Makes sure that only one server holds the live rooms. During a deployment the old and the new
 * server run side by side: the newer one announces itself and waits, the older one saves its rooms
 * and lets go, and only then does this return.
 */
export async function takeLeadership(redis: Redis, options: LeadershipOptions): Promise<Leadership> {
  const id = `${Date.now()}-${randomUUID()}`;
  while ((await redis.set(LEADER, id, 'EX', CLAIM_SECONDS, 'NX')) !== 'OK') {
    await redis.set(SUCCESSOR, id, 'EX', SUCCESSOR_SECONDS);
    await sleep(BEAT_MS);
  }
  // Whoever is still waiting announces itself again; the announcement of a dead server must not count.
  await redis.del(SUCCESSOR);

  let state: 'leading' | 'retiring' | 'resting' | 'released' = 'leading';
  let desertedSince: number | null = null;
  const letGo = () => redis.eval(LET_GO, 1, LEADER, id);

  const stepDown = async () => {
    state = 'retiring';
    await options.retire();
    if (state !== 'retiring') return;
    state = 'resting';
    await letGo();
  };

  const lead = async () => {
    const isHeld = (await redis.eval(RENEW, 1, LEADER, id, CLAIM_SECONDS)) === 1;
    if (state !== 'leading') return;
    // The claim can run out while Redis is unreachable. Take it back unless another server was faster.
    const isLost = !isHeld && (await redis.set(LEADER, id, 'EX', CLAIM_SECONDS, 'NX')) !== 'OK';
    const successor = await redis.get(SUCCESSOR);
    const isReplaced = successor !== null && startOf(successor) > startOf(id);
    if (state === 'leading' && (isLost || isReplaced)) {
      stepDown().catch((error: unknown) => console.error('Could not hand over properly', error));
    }
  };

  const rest = async () => {
    if ((await redis.exists(LEADER)) === 1) desertedSince = null;
    else desertedSince ??= Date.now();
    if (state !== 'resting' || desertedSince === null || Date.now() - desertedSince < DESERTED_MS) return;
    state = 'released';
    options.onDeserted();
  };

  const keepWatch = async () => {
    while (state !== 'released') {
      await sleep(BEAT_MS);
      // Without Redis nobody can take over either, so carry on.
      await (state === 'resting' ? rest() : lead()).catch((error: unknown) =>
        console.error('Could not check the leadership', error),
      );
    }
  };
  void keepWatch();

  return {
    async release() {
      state = 'released';
      await letGo();
    },
  };
}
