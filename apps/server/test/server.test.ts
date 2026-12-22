import type { ClientToServerEvents, RoomSnapshot, ServerToClientEvents } from '@xiangqi/protocol';
import { fileURLToPath } from 'node:url';
import { io, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { createMemoryStore } from '../src/roomStore.ts';
import { startServer, type RunningServer } from '../src/server.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

const webRoot = fileURLToPath(new URL('./fixtures/web', import.meta.url));
let server: RunningServer;
let clients: Client[] = [];

beforeEach(async () => {
  server = await startServer({
    port: 0, sessionSecret: 'x'.repeat(32), store: createMemoryStore(), webRoot, trustedProxies: 0,
  });
});

afterEach(async () => {
  clients.forEach((client) => client.close());
  clients = [];
  await server.close();
});

async function connect(token?: string): Promise<{ client: Client; token: string }> {
  const client: Client = io(`http://localhost:${server.port}`, {
    transports: ['websocket'], auth: { token }, reconnection: false,
  });
  clients.push(client);
  const session = await new Promise<{ token: string }>((resolve) => client.once('session', resolve));
  return { client, token: session.token };
}

const stateWhere = (client: Client, accept: (room: RoomSnapshot) => boolean) =>
  new Promise<RoomSnapshot>((resolve) => {
    const listen = (room: RoomSnapshot) => {
      if (!accept(room)) return;
      client.off('room:state', listen);
      resolve(room);
    };
    client.on('room:state', listen);
  });

async function startMatch() {
  const red = await connect();
  const black = await connect();
  const created = await red.client.emitWithAck('room:create', { mainMinutes: 10, side: 'red' });
  if (!created.ok) throw new Error(created.error);
  const started = stateWhere(red.client, (room) => room.status === 'playing');
  const joined = await black.client.emitWithAck('room:join', { code: created.code });
  if (!joined.ok) throw new Error(joined.error);
  return { red, black, code: created.code, forRed: await started, forBlack: joined.room };
}

describe('a match over sockets', () => {
  test('each player is told their own side, and moves reach both', async () => {
    const { red, black, code, forRed, forBlack } = await startMatch();
    expect([forRed.you, forBlack.you]).toEqual(['red', 'black']);

    const seen = stateWhere(black.client, (room) => room.moves.length === 1);
    expect(await red.client.emitWithAck('game:move', { code, move: 'h2e2', clientSeq: 1, ply: 0 })).toEqual({ ok: true });
    expect((await seen).moves).toEqual(['h2e2']);
  });

  test('the opponent sees a disconnect, and a reconnect restores the game', async () => {
    const { red, black, code } = await startMatch();
    await red.client.emitWithAck('game:move', { code, move: 'h2e2', clientSeq: 1, ply: 0 });

    const gone = stateWhere(red.client, (room) => room.players.black?.absentUntil != null);
    black.client.close();
    expect((await gone).players.black?.absentUntil).toBeGreaterThan(Date.now() + 50_000);

    const back = stateWhere(red.client, (room) => room.players.black?.absentUntil === null);
    const again = await connect(black.token);
    const joined = await again.client.emitWithAck('room:join', { code });
    expect(joined).toMatchObject({ ok: true, room: { you: 'black', moves: ['h2e2'], status: 'playing' } });
    await back;
  });

  test('a player with a second tab open is not gone when one tab closes', async () => {
    const { red, black, code } = await startMatch();
    const secondTab = await connect(black.token);
    await secondTab.client.emitWithAck('room:join', { code });
    black.client.close();
    await new Promise((resolve) => setTimeout(resolve, 100));
    const next = stateWhere(red.client, () => true);
    await red.client.emitWithAck('game:move', { code, move: 'h2e2', clientSeq: 1, ply: 0 });
    expect((await next).players.black?.absentUntil).toBeNull();
  });

  test('a third person is turned away', async () => {
    const { code } = await startMatch();
    const third = await connect();
    expect(await third.client.emitWithAck('room:join', { code })).toEqual({ ok: false, error: 'room-full' });
  });
});

test('a host can return to the waiting room after losing the connection', async () => {
  const { client, token } = await connect();
  const created = await client.emitWithAck('room:create', { mainMinutes: 10, side: 'red' });
  if (!created.ok) throw new Error(created.error);
  client.close();
  const again = await connect(token);
  // The host may still come back to the room for a while.
  const joined = await again.client.emitWithAck('room:join', { code: created.code });
  expect(joined).toMatchObject({ ok: true, room: { status: 'waiting', players: { red: { absentUntil: null } } } });
});

describe('hostile clients', () => {
  test('malformed payloads and missing callbacks are survived', async () => {
    const { client } = await connect();
    const raw = client as unknown as Socket;
    expect(await raw.emitWithAck('room:join', null)).toEqual({ ok: false, error: 'bad-request' });
    expect(await raw.emitWithAck('game:move', { code: '123456', move: {}, clientSeq: 1 })).toEqual({ ok: false, error: 'bad-request' });
    raw.emit('room:join');
    raw.emit('room:join', { code: '123456' }, 'not a function');
    expect(await client.emitWithAck('room:join', { code: '123456' })).toEqual({ ok: false, error: 'room-not-found' });
  });

  test('guessing room codes is throttled across connections', async () => {
    const replies: string[] = [];
    for (let i = 0; i < 40; i++) {
      const { client } = i % 10 === 0 ? await connect() : { client: clients.at(-1)! };
      const reply = await client.emitWithAck('room:join', { code: String(100_000 + i) });
      replies.push(reply.ok ? 'ok' : reply.error);
    }
    expect(replies.at(-1)).toBe('too-many-requests');
  });
});

test('returning to a room again and again is not mistaken for guessing', async () => {
  const { black, code } = await startMatch();
  for (let i = 0; i < 4; i++) {
    const { client } = await connect(black.token);
    for (let n = 0; n < 10; n++) expect((await client.emitWithAck('room:join', { code })).ok).toBe(true);
  }
});

test('health check and security headers', async () => {
  const response = await fetch(`http://localhost:${server.port}/healthz`);
  expect(response.status).toBe(200);
  expect(response.headers.get('content-security-policy')).toContain("default-src 'self'");
  expect((await fetch(`http://localhost:${server.port}/room/123456`)).status).toBe(200);
});

test.each(['bytes=5-2', 'bytes=999-', 'bytes=-', 'nonsense'])('a file request with Range %s does no harm', async (range) => {
  const response = await fetch(`http://localhost:${server.port}/index.html`, { headers: { Range: range } });
  expect(response.status).toBe(200);
  expect(await response.text()).toContain('fixture');
  expect((await fetch(`http://localhost:${server.port}/healthz`)).status).toBe(200);
});

test('a player can return to a game although the address has used up its guesses', async () => {
  const { black, code } = await startMatch();
  const guesser = await connect();
  for (let i = 0; i < 29; i++) await guesser.client.emitWithAck('room:join', { code: String(100_000 + i) });
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  for (let i = 0; i < 5; i++) await guesser.client.emitWithAck('room:join', { code: '000009' });
  const again = await connect(black.token);
  expect((await again.client.emitWithAck('room:join', { code })).ok).toBe(true);
});

test('one address cannot hold an unlimited number of connections', async () => {
  const open = (index: number) => new Promise<boolean>((resolve) => {
    const client: Client = io(`http://localhost:${server.port}`, { transports: ['websocket'], reconnection: false, forceNew: true });
    clients.push(client);
    client.once('connect', () => resolve(true));
    client.once('connect_error', () => resolve(index < 0));
  });
  const results = await Promise.all(Array.from({ length: 70 }, (_, i) => open(i)));
  expect(results.filter(Boolean)).toHaveLength(50);
});
