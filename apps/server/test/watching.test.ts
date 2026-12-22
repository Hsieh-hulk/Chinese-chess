import type { WatchSnapshot } from '@xiangqi/protocol';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { startHarness, type Client, type Harness } from './harness.ts';

let harness: Harness;
beforeEach(async () => void (harness = await startHarness()));
afterEach(() => harness.close());

const pause = (ms = 100) => new Promise((resolve) => setTimeout(resolve, ms));
const nextWatch = (client: Client, accept: (room: WatchSnapshot) => boolean) =>
  new Promise<WatchSnapshot>((resolve) => client.on('watch:state', (room) => accept(room) && resolve(room)));

async function startMatch() {
  const [red, black] = [await harness.connect(), await harness.connect()];
  const created = await red.client.emitWithAck('room:create', { mainMinutes: 10, side: 'red' });
  if (!created.ok) throw new Error(created.error);
  await black.client.emitWithAck('room:join', { code: created.code });
  return { red: red.client, black: black.client, code: created.code };
}

describe('watching', () => {
  test('a visitor follows a game without getting anything that belongs to the players', async () => {
    const { red, code } = await startMatch();
    const { client } = await harness.connect();
    const joined = await client.emitWithAck('watch:join', { code });
    if (!joined.ok) throw new Error(joined.error);
    for (const secret of ['you', 'lastSeq', 'offer', 'declined']) expect(joined.room).not.toHaveProperty(secret);

    const seen = nextWatch(client, (room) => room.moves.length === 1);
    await red.emitWithAck('game:move', { code, move: 'h2e2', clientSeq: 1, ply: 0 });
    expect((await seen).moves).toEqual(['h2e2']);
    expect(await client.emitWithAck('game:move', { code, move: 'h9g7', clientSeq: 1, ply: 1 })).toEqual({ ok: false, error: 'not-in-room' });
  });

  test('visitors are counted, for the players too', async () => {
    const { red, code } = await startMatch();
    const { client } = await harness.connect();
    const count = (expected: number) =>
      new Promise<void>((resolve) => red.on('watch:count', ({ watchers }) => watchers === expected && resolve()));
    const counted = count(1);
    await client.emitWithAck('watch:join', { code });
    await counted;
    const left = count(0);
    client.close();
    await left;
  });

  test('coming and going is announced sparingly, and strangers cause nothing at all', async () => {
    const { red, code } = await startMatch();
    const [a, stranger] = [await harness.connect(), await harness.connect()];
    let messages = 0;
    red.onAny(() => (messages += 1));
    a.client.onAny(() => (messages += 1));
    for (let i = 0; i < 10; i++) await stranger.client.emitWithAck('watch:leave', { code });
    for (let i = 0; i < 5; i++) {
      await a.client.emitWithAck('watch:join', { code });
      await a.client.emitWithAck('watch:leave', { code });
    }
    await a.client.emitWithAck('watch:join', { code });
    await pause(2_500);
    expect(messages).toBeLessThanOrEqual(4);
  });

  test('a waiting room cannot be watched, and players do not watch their own game', async () => {
    const host = await harness.connect();
    const created = await host.client.emitWithAck('room:create', { mainMinutes: 10, side: 'red' });
    if (!created.ok) throw new Error(created.error);
    const { client } = await harness.connect();
    expect(await client.emitWithAck('watch:join', { code: created.code })).toEqual({ ok: false, error: 'room-not-found' });
    const { red, code } = await startMatch();
    expect(await red.emitWithAck('watch:join', { code })).toEqual({ ok: false, error: 'is-playing' });
  });

  test('only ranked games are listed', async () => {
    await startMatch();
    const { client } = await harness.connect();
    expect(await client.emitWithAck('watch:list', {})).toEqual({ ok: true, games: [] });
    const players = [await harness.connect(), await harness.connect()];
    for (const player of players) await player.client.emitWithAck('queue:join', {});
    expect(await client.emitWithAck('watch:list', {})).toMatchObject({
      ok: true, games: [{ red: { rating: 1200 }, black: { rating: 1200 }, plies: 0, watchers: 0 }],
    });
  });
});

describe('phrases', () => {
  const heard = (client: Client) => {
    const phrases: unknown[] = [];
    client.on('chat:said', (said) => phrases.push(said));
    return phrases;
  };

  test('players reach everyone, visitors only each other', async () => {
    const { red, black, code } = await startMatch();
    const [a, b] = [await harness.connect(), await harness.connect()];
    await a.client.emitWithAck('watch:join', { code });
    await b.client.emitWithAck('watch:join', { code });
    const [atBlack, atA, atB] = [heard(black), heard(a.client), heard(b.client)];
    expect(await red.emitWithAck('chat:say', { code, phrase: 'greeting' })).toEqual({ ok: true });
    expect(await a.client.emitWithAck('chat:say', { code, phrase: 'brilliant' })).toEqual({ ok: true });
    await pause();
    expect(atBlack).toEqual([{ code, from: 'red', phrase: 'greeting' }]);
    expect(atA).toEqual([{ code, from: 'red', phrase: 'greeting' }, { code, from: 'watcher', phrase: 'brilliant' }]);
    expect(atB).toEqual(atA);
  });

  test('only the prepared phrases exist, and they cannot be used to pester', async () => {
    const { red, code } = await startMatch();
    expect(await red.emitWithAck('chat:say', { code, phrase: 'free text' } as never)).toEqual({ ok: false, error: 'bad-request' });
    const replies = [];
    for (let i = 0; i < 5; i++) replies.push(await red.emitWithAck('chat:say', { code, phrase: 'greeting' }));
    expect(replies.at(-1)).toEqual({ ok: false, error: 'too-many-requests' });
  });

  test('fresh identities do not get a crowd around the limit', async () => {
    const { code } = await startMatch();
    let allowed = 0;
    for (let i = 0; i < 20; i++) {
      const { client } = await harness.connect();
      await client.emitWithAck('watch:join', { code });
      if ((await client.emitWithAck('chat:say', { code, phrase: 'cheer' })).ok) allowed += 1;
    }
    expect(allowed).toBeLessThan(16);
  });

  test('outsiders are not heard', async () => {
    const { code } = await startMatch();
    const { client } = await harness.connect();
    expect(await client.emitWithAck('chat:say', { code, phrase: 'greeting' })).toEqual({ ok: false, error: 'not-in-room' });
  });
});

test('a retired server stays healthy but takes no more players', async () => {
  const { red } = await startMatch();
  const dropped = new Promise((resolve) => red.once('disconnect', resolve));
  await harness.server.retire();
  await dropped;
  expect((await fetch(`${harness.url}/healthz`)).status).toBe(200);
  const refused = new Promise((resolve) => red.once('connect_error', resolve));
  red.connect();
  await refused;
});
