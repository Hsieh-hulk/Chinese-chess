import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Room } from '../src/match.ts';
import { createMemoryStore } from '../src/roomStore.ts';
import { RoomService } from '../src/roomService.ts';

const host = { playerId: 'host', name: '棋友 1' };
const guest = { playerId: 'guest', name: '棋友 2' };

beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => vi.useRealTimers());

function setup(store = createMemoryStore()) {
  const published: { code: string; room: Room | null }[] = [];
  const service = new RoomService({ store, publish: (code, room) => published.push({ code, room }) });
  return { service, store, published, last: () => published.at(-1)?.room };
}

const codeOf = (created: ReturnType<RoomService['create']>): string => {
  if (!created.ok) throw new Error(created.error);
  return created.code;
};

function startGame(service: RoomService): string {
  const code = codeOf(service.create(host, { mainMinutes: 10, side: 'red' }));
  service.join(guest, code);
  return code;
}

describe('RoomService', () => {
  test('rooms get distinct six-digit codes', () => {
    const { service } = setup();
    const codes = Array.from({ length: 50 }, (_, i) =>
      codeOf(service.create({ playerId: `p${i}`, name: '' }, { mainMinutes: 10, side: 'random' })));
    expect(new Set(codes).size).toBe(50);
    expect(codes.every((code) => /^\d{6}$/.test(code))).toBe(true);
  });

  test('a player has at most one waiting room', () => {
    const { service } = setup();
    const first = codeOf(service.create(host, { mainMinutes: 10, side: 'red' }));
    service.create(host, { mainMinutes: 5, side: 'red' });
    expect(service.join(guest, first)).toEqual({ ok: false, error: 'room-not-found' });
  });

  test('a player can only be in a few unfinished games at once', () => {
    const { service } = setup();
    for (let i = 0; i < 3; i++) startGame(service);
    expect(service.create(host, { mainMinutes: 10, side: 'red' })).toEqual({ ok: false, error: 'too-many-games' });
    const other = codeOf(service.create({ playerId: 'z', name: '' }, { mainMinutes: 10, side: 'red' }));
    expect(service.join(guest, other)).toEqual({ ok: false, error: 'too-many-games' });
  });

  test('strangers cannot act in a room', () => {
    const { service } = setup();
    const code = startGame(service);
    expect(service.act({ playerId: 'x', name: '' }, code, { type: 'resign' })).toEqual({ ok: false, error: 'not-in-room' });
    expect(service.act(host, '000000', { type: 'resign' })).toEqual({ ok: false, error: 'room-not-found' });
  });

  test('the server ends the game by itself when time runs out', () => {
    const { service, last } = setup();
    startGame(service);
    vi.advanceTimersByTime(149_999);
    expect(last()?.status).toBe('playing');
    vi.advanceTimersByTime(1);
    expect(last()?.result).toEqual({ winner: 'black', reason: 'timeout' });
  });

  test('an absent player loses after the grace period unless they return', () => {
    const { service, last } = setup();
    const code = startGame(service);
    service.disconnected(guest.playerId, code);
    vi.advanceTimersByTime(59_000);
    service.connected(guest.playerId, code);
    vi.advanceTimersByTime(5_000);
    expect(last()?.status).toBe('playing');
    service.disconnected(guest.playerId, code);
    vi.advanceTimersByTime(60_000);
    expect(last()?.result).toEqual({ winner: 'red', reason: 'abandoned' });
  });

  test('leaving a waiting room closes it', () => {
    const { service, published } = setup();
    const code = codeOf(service.create(host, { mainMinutes: 10, side: 'red' }));
    service.leave(host, code);
    expect(published.at(-1)).toEqual({ code, room: null });
    expect(service.join(guest, code)).toEqual({ ok: false, error: 'room-not-found' });
  });

  test('games continue after a restart', async () => {
    const { service, store } = setup();
    const code = startGame(service);
    service.act(host, code, { type: 'move', move: 'h2e2', clientSeq: 1, ply: 0 });
    await service.close();

    vi.advanceTimersByTime(3_600_000);
    const restarted = setup(store);
    await restarted.service.restoreAll();
    const joined = restarted.service.join(guest, code);
    expect(joined.ok && joined.room.game.history).toHaveLength(1);
    restarted.service.connected(host.playerId, code);
    restarted.service.connected(guest.playerId, code);
    vi.advanceTimersByTime(149_999);
    expect(restarted.last()?.status).toBe('playing');
  });

  test('one damaged record does not stop the others from loading', async () => {
    const store = createMemoryStore();
    const first = setup(store);
    const code = startGame(first.service);
    await first.service.close();
    await store.save('999999', 'garbage');
    const warn = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { service } = setup(store);
    await service.restoreAll();
    expect(service.join(guest, code).ok).toBe(true);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  test('a failing store does not interrupt play', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const store = { ...createMemoryStore(), save: () => Promise.reject(new Error('down')) };
    const { service } = setup(store);
    const code = startGame(service);
    expect(service.act(host, code, { type: 'move', move: 'h2e2', clientSeq: 1, ply: 0 }).ok).toBe(true);
    await service.close();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
