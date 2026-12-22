import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { Database } from '../src/db/database.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDatabase } from '../src/db/pglite.ts';
import { createRecords, type FinishedMatch, type Records } from '../src/records.ts';

let db: Database;
let records: Records;

beforeAll(async () => {
  db = await createPgliteDatabase();
  await migrate(db);
  records = createRecords(db);
});
afterAll(() => db.close());

const newPlayer = (name = '棋友 1234') => ({ playerId: randomUUID(), name });

function finished(change: Partial<FinishedMatch> = {}): FinishedMatch {
  return {
    id: randomUUID(), ranked: true, red: newPlayer('紅'), black: newPlayer('黑'),
    result: { winner: 'red', reason: 'checkmate' }, moves: Array(10).fill('h2e2'),
    thinkTimes: Array(10).fill(1_000),
    startedAt: 1_000, endedAt: 61_000, ...change,
  };
}

describe('recording matches', () => {
  test('a ranked win changes both ratings and is counted', async () => {
    const match = finished();
    expect(await records.recordMatch(match)).toEqual({ red: 20, black: -20 });
    expect(await records.profile(match.red)).toMatchObject({ rating: 1220, wins: 1, losses: 0, draws: 0 });
    expect(await records.profile(match.black)).toMatchObject({ rating: 1180, wins: 0, losses: 1, draws: 0 });
  });

  test('recording the same match again changes nothing', async () => {
    const match = finished();
    await records.recordMatch(match);
    expect(await records.recordMatch(match)).toEqual({ red: 20, black: -20 });
    expect(await records.profile(match.red)).toMatchObject({ rating: 1220, wins: 1 });
  });

  test('simultaneous results for one player are all counted', async () => {
    const red = newPlayer();
    await Promise.all(Array.from({ length: 5 }, () => records.recordMatch(finished({ red }))));
    expect((await records.profile(red)).wins).toBe(5);
  });

  test('a game that ends within ten plies is not rated', async () => {
    const match = finished({ moves: Array(9).fill('h2e2') });
    expect(await records.recordMatch(match)).toBeNull();
    expect(await records.profile(match.black)).toMatchObject({ rating: 1200, losses: 0 });
  });

  test('only three games a day between the same two players are rated', async () => {
    const [red, black] = [newPlayer(), newPlayer()];
    const endedAt = Date.now();
    for (let i = 0; i < 5; i++) {
      const seats = i % 2 === 0 ? { red, black } : { red: black, black: red };
      await records.recordMatch(finished({ ...seats, endedAt }));
    }
    const { wins, losses } = await records.profile(red);
    expect(wins + losses).toBe(3);
    expect(await records.recordMatch(finished({ red, black, endedAt: endedAt + 25 * 3_600_000 }))).not.toBeNull();
  });

  test('private and voided matches are kept but not rated', async () => {
    const player = newPlayer();
    expect(await records.recordMatch(finished({ red: player, ranked: false }))).toBeNull();
    const voided = finished({ red: player, result: { winner: null, reason: 'abandoned' } });
    expect(await records.recordMatch(voided)).toBeNull();
    expect(await records.profile(player)).toMatchObject({ rating: 1200, wins: 0, draws: 0 });
    expect((await records.listMatches(player.playerId, null)).matches).toHaveLength(2);
  });
});

describe('reading matches', () => {
  test('the list is newest first, in pages, from the player\'s side', async () => {
    const player = newPlayer();
    for (let i = 0; i < 23; i++) await records.recordMatch(finished({ black: player, endedAt: i * 1000 }));
    const first = await records.listMatches(player.playerId, null);
    expect(first.matches).toHaveLength(20);
    expect(first.matches[0]).toMatchObject({ you: 'black', endedAt: 22_000, plies: 10, ranked: true });
    const second = await records.listMatches(player.playerId, first.next);
    expect(second.matches.map((m) => m.endedAt)).toEqual([2_000, 1_000, 0]);
    expect(second.next).toBeNull();
  });

  test('a match can be opened by anyone with its id, without revealing player ids', async () => {
    const match = finished();
    await records.recordMatch(match);
    const detail = await records.getMatch(match.id, 'someone');
    expect(detail).toMatchObject({
      you: null, moves: match.moves, red: { name: '紅', rating: 1200, change: 20 }, result: match.result,
    });
    expect(JSON.stringify(detail)).not.toContain(match.red.playerId);
    expect(await records.getMatch(randomUUID(), 'someone')).toBeNull();
  });
});

describe('Google accounts', () => {
  test('linking keeps the guest\'s history, and signing in elsewhere returns to it', async () => {
    const guest = newPlayer('棋友 1111');
    await records.recordMatch(finished({ red: guest }));
    expect(await records.signInWithGoogle(guest, 'sub-1')).toEqual(guest);
    expect(await records.isLinked(guest.playerId)).toBe(true);
    expect(await records.signInWithGoogle(newPlayer(), 'sub-1')).toEqual(guest);
  });

  test('another Google account on a linked player starts a player of its own', async () => {
    const first = newPlayer();
    await records.signInWithGoogle(first, 'sub-2');
    const second = await records.signInWithGoogle(first, 'sub-3');
    expect(second.playerId).not.toBe(first.playerId);
    expect(await records.signInWithGoogle(newPlayer(), 'sub-2')).toEqual(first);
  });

  test('two sign-ins at the same moment agree on one player', async () => {
    const [a, b] = await Promise.all([
      records.signInWithGoogle(newPlayer(), 'sub-4'), records.signInWithGoogle(newPlayer(), 'sub-4'),
    ]);
    expect(a).toEqual(b);
  });
});

test('machine-like play is flagged for review, on the right side only', async () => {
  const steady = Array.from({ length: 80 }, (_, i) => (i % 2 === 0 ? 5_000 : [800, 9_000, 25_000, 3_000][(i >> 1) % 4]!));
  const match = finished({ moves: Array(80).fill('h2e2'), thinkTimes: steady });
  await records.recordMatch(match);
  const [row] = await db.query('select red_flagged, black_flagged, think_ms from matches where id = $1', [match.id]);
  expect(row).toMatchObject({ red_flagged: true, black_flagged: false, think_ms: steady });
});

describe('schema', () => {
  test('migrating twice is harmless', async () => {
    await migrate(db);
  });

  test('every table is closed to the public API roles', async () => {
    const tables = await db.query<{ relname: string; relrowsecurity: boolean }>(
      "select relname, relrowsecurity from pg_class where relkind = 'r' and relnamespace = 'public'::regnamespace",
    );
    expect(tables.length).toBeGreaterThanOrEqual(3);
    expect(tables.filter((table) => !table.relrowsecurity)).toEqual([]);
  });
});
