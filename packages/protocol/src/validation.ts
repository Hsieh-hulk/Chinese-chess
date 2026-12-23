import { z } from 'zod';
import { MAIN_MINUTES, VARIANTS } from './options.ts';
import { PLAYER_PHRASES, WATCHER_PHRASES, type Phrase } from './phrases.ts';

const phrases = Object.keys({ ...PLAYER_PHRASES, ...WATCHER_PHRASES }) as Phrase[];

const code = z.string().regex(/^\d{6}$/);

/** Everything a client may send. The server parses each payload before looking at it. */
export const clientMessages = {
  'room:create': z.object({
    mainMinutes: z.union(MAIN_MINUTES.map((minutes) => z.literal(minutes))),
    side: z.enum(['red', 'black', 'random']),
    /** Xiangqi unless told otherwise. */
    variant: z.enum(VARIANTS).optional(),
  }),
  'room:join': z.object({ code }),
  'room:leave': z.object({ code }),
  'queue:join': z.object({}),
  'queue:leave': z.object({}),
  'watch:list': z.object({}),
  'watch:join': z.object({ code }),
  'watch:leave': z.object({ code }),
  'chat:say': z.object({ code, phrase: z.enum(phrases) }),
  'profile:get': z.object({}),
  /** `before` is the `next` of the previous page. */
  'match:list': z.object({ before: z.int().positive().nullable() }),
  'match:get': z.object({ id: z.uuid() }),
  'game:move': z.object({
    code,
    /** A single square turns up the piece there, in dark chess. */
    move: z.string().regex(/^[a-i]\d([a-i]\d)?$/),
    /** Numbers this player's moves, so that a repeated message is played once. */
    clientSeq: z.int().positive(),
    /** Moves on the board when this one was chosen; it is only good for that position. */
    ply: z.int().nonnegative(),
  }),
  'game:resign': z.object({ code }),
  'game:offer': z.object({ code, kind: z.enum(['draw', 'undo', 'rematch']) }),
  'game:answer': z.object({ code, offerId: z.int().positive(), accept: z.boolean() }),
};
