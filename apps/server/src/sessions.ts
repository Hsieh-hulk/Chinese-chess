import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Player } from './match.ts';

export interface Sessions {
  tokenFor(player: Player): string;
  issue(): { token: string; player: Player };
  /** The player a token was issued to, or null if the token is not genuine. */
  verify(token: unknown): Player | null;
}

const NAME_PREFIX = '棋友 ';

/** Guest identities as signed tokens, so nothing has to be stored for them. */
export function createSessions(secret: string): Sessions {
  const sign = (body: string) => createHmac('sha256', secret).update(body).digest();
  const tokenFor = ({ playerId, name }: Player) => {
    const body = `${playerId}.${name.slice(NAME_PREFIX.length)}`;
    return `${body}.${sign(body).toString('base64url')}`;
  };

  return {
    tokenFor,
    issue() {
      const player = { playerId: randomUUID(), name: `${NAME_PREFIX}${randomInt(1000, 10_000)}` };
      return { token: tokenFor(player), player };
    },
    verify(token) {
      if (typeof token !== 'string') return null;
      const [playerId, number, signature] = token.split('.');
      if (!playerId || !number || !signature) return null;
      const given = Buffer.from(signature, 'base64url');
      const expected = sign(`${playerId}.${number}`);
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
      return { playerId, name: `${NAME_PREFIX}${number}` };
    },
  };
}
