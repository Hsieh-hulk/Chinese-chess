import { randomUUID } from 'node:crypto';
import { clientMessages } from '@xiangqi/protocol/validation';
import { formatDeal, parseDeal, recordDark, type Side } from '@xiangqi/rules';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import * as match from '../src/match.ts';
import type { Room, Transition } from '../src/match.ts';
import type { FinishedMatch } from '../src/records.ts';
import { RoomService } from '../src/roomService.ts';
import { createMemoryStore } from '../src/roomStore.ts';
import { startHarness, stateWhere, type Harness } from './harness.ts';

const T0 = 1_000_000;
const host = { playerId: randomUUID(), name: '棋友 1' };
const guest = { playerId: randomUUID(), name: '棋友 2' };
/** a0 to h0 hold K A A B B R R N; the black pieces lie on ranks 2 and 3. */
const DEAL = parseDeal('KAABBRRNNCCPPPPPkaabbrrnnccppppp');

const ok = (transition: Transition): Room => {
  if (!transition.ok) throw new Error(transition.error);
  return transition.room;
};
const withDeal = (room: Room, deal: typeof DEAL): Room => {
  if (room.variant !== 'dark') throw new Error('Not dark chess');
  return { ...room, deal };
};
const waiting = () => match.createRoom({ code: '123456', host, hostSide: 'red', mainMinutes: 10, variant: 'dark', now: T0 });
const playing = () => withDeal(ok(match.join(waiting(), guest, T0)), DEAL);

const attempt = (room: Room, side: Side, move: string) => ({
  move, clientSeq: room.seats[side]!.lastSeq + 1, ply: room.game.history.length,
});
const playAll = (room: Room, moves: string): Room => moves.split(' ').reduce((state, move) => {
  const side = state.game.position.turn;
  return ok(match.move(state, side, attempt(state, side, move), T0));
}, room);

describe('dark chess rooms', () => {
  test('a flip is recorded with what it turned up', () => {
    const room = playAll(playing(), 'a0 a2');
    expect(match.snapshotFor(room, 'black', 0, T0)).toMatchObject({ variant: 'dark', moves: ['a0=K', 'a2=k'] });
    expect(room.variant === 'dark' && recordDark(room.game)).toEqual(['a0=K', 'a2=k']);
  });

  test.each([['b0b1'], ['a0=K'], ['i0'], ['h2e2']])('%s is refused at the start', (move) => {
    expect(match.move(playing(), 'red', attempt(playing(), 'red', move), T0)).toEqual({ ok: false, error: 'illegal-move' });
  });

  test('xiangqi rooms do not know flips', () => {
    const room = ok(match.join(match.createRoom({ code: '1', host, hostSide: 'red', mainMinutes: 10, now: T0 }), guest, T0));
    expect(room.variant).toBe('xiangqi');
    expect(match.move(room, 'red', attempt(room, 'red', 'a0'), T0)).toEqual({ ok: false, error: 'illegal-move' });
  });

  test('nothing can be taken back, since a piece once seen stays known', () => {
    expect(match.offer(playAll(playing(), 'a0 a2'), 'red', 'undo', T0)).toEqual({ ok: false, error: 'not-in-dark' });
  });

  test('a rematch is dealt afresh', () => {
    const over = ok(match.resign(playAll(playing(), 'a0'), 'black', T0));
    const offered = ok(match.offer(over, 'red', 'rematch', T0));
    const again = ok(match.answer(offered, 'black', offered.offer!.id, true, T0));
    expect(again).toMatchObject({ variant: 'dark', status: 'playing' });
    expect(again.game.history).toHaveLength(0);
    expect(formatDeal(again.deal!)).not.toBe(formatDeal(DEAL));
  });

  test('a saved room keeps its deal', () => {
    const room = playAll(playing(), 'a0 a2 a1');
    const restored = match.restore(match.serialize(room), T0);
    expect(restored.game).toEqual(room.game);
    expect(restored.deal).toEqual(room.deal);
    expect(match.snapshotFor(playAll(restored, 'b2'), 'red', 0, T0).moves.at(-1)).toBe('b2=a');
  });

  test('a room saved before there was dark chess is still read', () => {
    const plain = match.createRoom({ code: '1', host, hostSide: 'red', mainMinutes: 10, now: T0 });
    const saved = JSON.parse(match.serialize(plain)) as Record<string, unknown>;
    const old = Object.fromEntries(Object.entries(saved).filter(([key]) => key !== 'variant' && key !== 'deal'));
    expect(match.restore(JSON.stringify(old), T0).variant).toBe('xiangqi');
  });
});

describe('secrecy', () => {
  /** The same visible game, with everything that is still face down lying elsewhere. */
  function twins(): [Room, Room] {
    const swapped = [...DEAL.slice(0, 1), ...DEAL.slice(17, 24), ...DEAL.slice(8, 17), ...DEAL.slice(1, 8), ...DEAL.slice(24)];
    return [playAll(playing(), 'a0 a2'), playAll(withDeal(playing(), swapped), 'a0 a2')];
  }
  const alike = (room: Room): Room => ({ ...room, matchId: 'same' });

  test('no view depends on what lies face down, during the game or after it', () => {
    const [one, two] = twins().map(alike) as [Room, Room];
    const views = (room: Room) => [
      match.snapshotFor(room, 'red', 1, T0), match.snapshotFor(room, 'black', 1, T0), match.watchSnapshot(room, 1, T0),
    ];
    expect(formatDeal(one.deal!)).not.toBe(formatDeal(two.deal!));
    expect(views(one)).toEqual(views(two));
    expect(views(ok(match.resign(one, 'red', T0)))).toEqual(views(ok(match.resign(two, 'red', T0))));
    expect(views(one).some((view) => 'deal' in view)).toBe(false);
  });

  test('refusals do not depend on it either', () => {
    for (const room of twins()) {
      for (const move of ['b0c0', 'b2c2', 'a0b0', 'b0a0']) {
        expect(match.move(room, 'red', attempt(room, 'red', move), T0)).toEqual({ ok: false, error: 'illegal-move' });
      }
    }
  });

  test('the record of a game holds only what was turned up', async () => {
    const saved: FinishedMatch[] = [];
    const service = new RoomService({
      store: createMemoryStore(),
      publish: () => {},
      record: async (finished) => {
        saved.push(finished);
        return null;
      },
    });
    const created = service.create(host, { mainMinutes: 10, side: 'red', variant: 'dark' });
    if (!created.ok) throw new Error(created.error);
    service.join(guest, created.code);
    service.act(host, created.code, { type: 'move', move: 'a0', clientSeq: 1, ply: 0 });
    const room = service.find(created.code)!;
    service.act(guest, created.code, { type: 'resign' });
    await service.close();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ variant: 'dark', result: { winner: 'red', reason: 'resign' } });
    expect(saved[0]!.moves).toEqual([expect.stringMatching(/^a0=[KABNRCPkabnrcp]$/)]);
    expect(JSON.stringify(saved)).not.toContain(formatDeal(room.deal!));
  });
});

describe('messages', () => {
  const move = (text: string) => clientMessages['game:move'].safeParse({ code: '884920', move: text, clientSeq: 1, ply: 0 }).success;

  test('a flip names a square, and never a piece', () => {
    expect([move('a0'), move('h3'), move('a0b0')]).toEqual([true, true, true]);
    expect([move('a0=K'), move('z0'), move('')]).toEqual([false, false, false]);
  });

  test('a room may ask for either game', () => {
    const create = (variant?: string) => clientMessages['room:create'].safeParse({ mainMinutes: 10, side: 'red', variant }).success;
    expect([create(), create('dark'), create('xiangqi'), create('go')]).toEqual([true, true, true, false]);
  });
});

describe('over the network', () => {
  let harness: Harness;
  beforeEach(async () => void (harness = await startHarness()));
  afterEach(() => harness.close());

  test('two players and a visitor follow the same game, which ends up in the records', async () => {
    const [red, black, visitor] = [await harness.connect(), await harness.connect(), await harness.connect()];
    const created = await red.client.emitWithAck('room:create', { mainMinutes: 10, side: 'red', variant: 'dark' });
    if (!created.ok) throw new Error(created.error);
    const { code } = created;
    await black.client.emitWithAck('room:join', { code });
    const watched = await visitor.client.emitWithAck('watch:join', { code });
    expect(watched).toMatchObject({ ok: true, room: { variant: 'dark', moves: [] } });
    const received: unknown[] = [];
    for (const { client } of [red, black, visitor]) client.onAny((...message) => received.push(message));

    const seen = stateWhere(black.client, (room) => room.moves.length === 1);
    expect(await red.client.emitWithAck('game:move', { code, move: 'c1', clientSeq: 1, ply: 0 })).toEqual({ ok: true });
    const { moves, matchId } = await seen;
    expect(moves).toEqual([expect.stringMatching(/^c1=[KABNRCPkabnrcp]$/)]);

    const over = stateWhere(black.client, (room) => room.status === 'finished');
    await black.client.emitWithAck('game:resign', { code });
    await over;
    await expect.poll(async () => black.client.emitWithAck('match:get', { id: matchId })).toMatchObject({
      ok: true, match: { variant: 'dark', moves, you: 'black', red: { change: null } },
    });
    expect(JSON.stringify(received)).not.toMatch(/deal|hidden/);
  });

  test('steady play is not flagged, since the engine review cannot read dark chess', async () => {
    await harness.records.recordMatch({
      id: randomUUID(), variant: 'dark', ranked: false, red: host, black: guest,
      result: { winner: null, reason: 'idle-limit' }, moves: Array<string>(80).fill('a0b0'),
      thinkTimes: Array<number>(80).fill(5_000), startedAt: T0, endedAt: T0 + 1,
    });
    const { matches } = await harness.records.listMatches(host.playerId, null);
    expect(matches[0]).toMatchObject({ variant: 'dark', result: { reason: 'idle-limit' } });
    expect(await harness.flagged()).toBe(0);
  });
});
