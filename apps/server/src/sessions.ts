import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Player } from './match.ts';

export interface Sessions {
  issue(): { token: string; player: Player };
  /** The player a token was issued to, or null if the token is not genuine. */
  verify(token: unknown): Player | null;
}

/** Guest identities as signed tokens, so nothing has to be stored for them. */
export function createSessions(secret: string): Sessions {
  const sign = (body: string) => createHmac('sha256', secret).update(body).digest();

  return {
    issue() {
      const playerId = randomUUID();
      const number = String(randomInt(1000, 10_000));
      const body = `${playerId}.${number}`;
      return {
        token: `${body}.${sign(body).toString('base64url')}`,
        player: { playerId, name: `棋友 ${number}` },
      };
    },
    verify(token) {
      if (typeof token !== 'string') return null;
      const [playerId, number, signature] = token.split('.');
      if (!playerId || !number || !signature) return null;
      const given = Buffer.from(signature, 'base64url');
      const expected = sign(`${playerId}.${number}`);
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
      return { playerId, name: `棋友 ${number}` };
    },
  };
}
