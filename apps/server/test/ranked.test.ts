import { afterEach, beforeEach, expect, test } from 'vitest';
import { startHarness, stateWhere, type Client, type Harness } from './harness.ts';

let harness: Harness;
beforeEach(async () => void (harness = await startHarness()));
afterEach(() => harness.close());

const MOVES = ['h2e2', 'h9g7', 'h0g2', 'b9c7', 'i0h0', 'a9b9', 'b0c2', 'i9i8', 'a0b0', 'c6c5'];

async function playPlies(code: string, red: Client, black: Client) {
  for (const [ply, move] of MOVES.entries()) {
    const client = ply % 2 === 0 ? red : black;
    const clientSeq = Math.floor(ply / 2) + 1;
    expect(await client.emitWithAck('game:move', { code, move, clientSeq, ply })).toEqual({ ok: true });
  }
}

async function pair() {
  const players = [await harness.connect(), await harness.connect()];
  const matched = players.map(({ client }) => new Promise<string>((resolve) => client.once('queue:matched', ({ code }) => resolve(code))));
  for (const { client } of players) expect(await client.emitWithAck('queue:join', {})).toEqual({ ok: true, rating: 1200, code: null });
  const [code, other] = await Promise.all(matched);
  expect(other).toBe(code);
  const seats: { client: Client; token: string; you: string }[] = [];
  for (const player of players) {
    const joined = await player.client.emitWithAck('room:join', { code: code! });
    if (!joined.ok) throw new Error(joined.error);
    expect(joined.room).toMatchObject({ ranked: true, status: 'playing' });
    seats.push({ ...player, you: joined.room.you });
  }
  return { code: code!, red: seats.find((s) => s.you === 'red')!, black: seats.find((s) => s.you === 'black')! };
}

test('two queued players meet, and the result moves their ratings', async () => {
  const { code, red, black } = await pair();
  await playPlies(code, red.client, black.client);
  const rated = stateWhere(red.client, (room) => room.ratingChange !== null);
  await black.client.emitWithAck('game:resign', { code });
  const room = await rated;
  expect(room.ratingChange).toEqual({ red: 20, black: -20 });
  expect(room.players.red?.rating).toBe(1200);

  expect(await red.client.emitWithAck('profile:get', {})).toMatchObject({ ok: true, profile: { rating: 1220, wins: 1, google: 'unavailable' } });
  const list = await black.client.emitWithAck('match:list', { before: null });
  expect(list).toMatchObject({ ok: true, page: { matches: [{ you: 'black', ranked: true, plies: 10 }], next: null } });
  const stranger = await harness.connect();
  expect(await stranger.client.emitWithAck('match:get', { id: room.matchId })).toMatchObject({ ok: true, match: { you: null, moves: MOVES } });
});

test('ranked games allow neither undo nor a rematch', async () => {
  const { code, red } = await pair();
  await red.client.emitWithAck('game:move', { code, move: 'h2e2', clientSeq: 1, ply: 0 });
  expect(await red.client.emitWithAck('game:offer', { code, kind: 'undo' })).toEqual({ ok: false, error: 'not-in-ranked' });
  await red.client.emitWithAck('game:resign', { code });
  expect(await red.client.emitWithAck('game:offer', { code, kind: 'rematch' })).toEqual({ ok: false, error: 'not-in-ranked' });
});

test('queueing during a ranked game leads back to it', async () => {
  const { code, red } = await pair();
  expect(await red.client.emitWithAck('queue:join', {})).toEqual({ ok: true, rating: 1200, code });
});

test('cancelling while the queue is still being entered counts', async () => {
  const [a, b] = [await harness.connect(), await harness.connect()];
  let matched = false;
  a.client.once('queue:matched', () => (matched = true));
  const joining = a.client.emitWithAck('queue:join', {});
  await a.client.emitWithAck('queue:leave', {});
  await joining;
  await b.client.emitWithAck('queue:join', {});
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(matched).toBe(false);
});

test('cancelling too late names the game that has begun', async () => {
  const { code, red } = await pair();
  expect(await red.client.emitWithAck('queue:leave', {})).toEqual({ ok: true, code });
});

test('leaving the queue or the site means not being matched', async () => {
  const a = await harness.connect();
  const b = await harness.connect();
  const c = await harness.connect();
  await a.client.emitWithAck('queue:join', {});
  await a.client.emitWithAck('queue:leave', {});
  await b.client.emitWithAck('queue:join', {});
  b.client.close();
  await new Promise((resolve) => setTimeout(resolve, 100));
  let matched = false;
  c.client.once('queue:matched', () => (matched = true));
  await c.client.emitWithAck('queue:join', {});
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(matched).toBe(false);
});

test('an unknown or malformed match id is refused', async () => {
  const { client } = await harness.connect();
  expect(await client.emitWithAck('match:get', { id: '7d4b8c9e-2f8e-4d4e-9c55-0f7a7a3b8f00' })).toEqual({ ok: false, error: 'match-not-found' });
  expect(await client.emitWithAck('match:get', { id: "' or 1=1" })).toEqual({ ok: false, error: 'bad-request' });
});
