import type { Side } from '@xiangqi/rules';
import { describe, expect, test } from 'vitest';
import * as match from '../src/match.ts';
import type { Room, Transition } from '../src/match.ts';

const T0 = 1_000_000;
const host = { playerId: 'host', name: '棋友 1' };
const guest = { playerId: 'guest', name: '棋友 2' };

const ok = (transition: Transition): Room => {
  if (!transition.ok) throw new Error(transition.error);
  return transition.room;
};
const reply = (room: Room, side: Side, accept: boolean, now = T0) =>
  match.answer(room, side, room.offer!.id, accept, now);
const waiting = () => match.createRoom({ code: '123456', host, hostSide: 'red', mainMinutes: 10, now: T0 });
const playing = () => ok(match.join(waiting(), guest, T0));

const attempt = (room: Room, side: Side, move: string) => ({
  move, clientSeq: room.seats[side]!.lastSeq + 1, ply: room.game.history.length,
});

function playAll(room: Room, moves: string, now = T0): Room {
  return moves.split(' ').reduce((state, move) => {
    const side = state.game.position.turn;
    return ok(match.move(state, side, attempt(state, side, move), now));
  }, room);
}

describe('seating', () => {
  test('a second player starts the game on the free side', () => {
    const room = playing();
    expect(room.status).toBe('playing');
    expect(match.sideOf(room, 'guest')).toBe('black');
    expect(room.turnStartedAt).toBe(T0);
  });

  test('a returning player keeps the seat and a third is turned away', () => {
    expect(match.sideOf(ok(match.join(playing(), host, T0)), 'host')).toBe('red');
    expect(match.join(playing(), { playerId: 'x', name: 'x' }, T0)).toEqual({ ok: false, error: 'room-full' });
  });
});

describe('moving', () => {
  test('a legal move is charged to the clock and passes the turn', () => {
    const room = ok(match.move(playing(), 'red', { move: 'h2e2', clientSeq: 1, ply: 0 }, T0 + 8_000));
    expect(room.clocks.red.mainLeft).toBe(592_000);
    expect(room.clocks.black.mainLeft).toBe(600_000);
    expect(room.turnStartedAt).toBe(T0 + 8_000);
    expect(room.game.position.turn).toBe('black');
  });

  test.each<[string, Side, string, string]>([
    ['out of turn', 'black', 'h9g7', 'not-your-turn'],
    ['illegal', 'red', 'h2h8', 'illegal-move'],
  ])('rejects a move that is %s', (_, side, move, error) => {
    expect(match.move(playing(), side, { move, clientSeq: 1, ply: 0 }, T0)).toEqual({ ok: false, error });
  });

  test('a repeated clientSeq is acknowledged without playing twice', () => {
    const room = playAll(playing(), 'h2e2 h9g7');
    expect(match.move(room, 'red', { move: 'b2b4', clientSeq: 1, ply: 0 }, T0)).toEqual({ ok: true, room });
  });

  test('no move is possible before the opponent arrives', () => {
    expect(match.move(waiting(), 'red', { move: 'h2e2', clientSeq: 1, ply: 0 }, T0)).toEqual({ ok: false, error: 'not-playing' });
  });

  test('a move that arrives after the time ran out loses instead', () => {
    const room = ok(match.move(playing(), 'red', { move: 'h2e2', clientSeq: 1, ply: 0 }, T0 + 150_000));
    expect(room.result).toEqual({ winner: 'black', reason: 'timeout' });
    expect(room.game.history).toHaveLength(0);
  });

  test('the rules engine ends the game', () => {
    const room = playAll(playing(), 'a0a1 a9a8 a1a0 a8a9 a0a1 a9a8 a1a0 a8a9');
    expect(room).toMatchObject({ status: 'finished', result: { winner: null, reason: 'repetition' } });
  });
});

describe('resigning and offers', () => {
  test('resigning gives the opponent the win at any time', () => {
    expect(ok(match.resign(playing(), 'red', T0)).result).toEqual({ winner: 'black', reason: 'resign' });
  });

  test('a draw needs the other side to accept', () => {
    const offered = ok(match.offer(playing(), 'black', 'draw', T0));
    expect(offered.offer).toMatchObject({ kind: 'draw', from: 'black' });
    expect(reply(offered, 'black', true)).toEqual({ ok: false, error: 'no-offer' });
    expect(ok(reply(offered, 'red', true)).result).toEqual({ winner: null, reason: 'agreement' });
  });

  test('a declined offer cannot be repeated until the offerer has moved again', () => {
    const declined = ok(reply(ok(match.offer(playing(), 'red', 'draw', T0)), 'black', false));
    expect(declined.offer).toBeNull();
    expect(match.offer(declined, 'red', 'draw', T0)).toEqual({ ok: false, error: 'offer-declined' });
    expect(match.offer(playAll(declined, 'h2e2'), 'red', 'draw', T0).ok).toBe(true);
  });

  test('declining one kind of offer also blocks the other, but never a rematch', () => {
    const declined = ok(reply(ok(match.offer(playAll(playing(), 'h2e2'), 'red', 'draw', T0)), 'black', false));
    expect(match.offer(declined, 'red', 'undo', T0)).toEqual({ ok: false, error: 'offer-declined' });
    expect(match.offer(ok(match.resign(declined, 'red', T0)), 'red', 'rematch', T0).ok).toBe(true);
  });

  test('moving withdraws a pending offer', () => {
    const offered = ok(match.offer(playing(), 'red', 'draw', T0));
    expect(playAll(offered, 'h2e2').offer).toBeNull();
  });

  test('undo returns to the turn of whoever asked', () => {
    const two = playAll(playing(), 'h2e2 h9g7');
    const byRed = ok(reply(ok(match.offer(two, 'red', 'undo', T0)), 'black', true, T0 + 5_000));
    expect(byRed.game.history).toHaveLength(0);
    expect(byRed.turnStartedAt).toBe(T0 + 5_000);
    const byBlack = ok(reply(ok(match.offer(two, 'black', 'undo', T0)), 'red', true));
    expect(byBlack.game.history).toHaveLength(1);
  });

  test('undo needs an own move to take back', () => {
    expect(match.offer(playAll(playing(), 'h2e2'), 'black', 'undo', T0)).toEqual({ ok: false, error: 'nothing-to-undo' });
  });

  test('a move meant for an earlier position is refused after an undo', () => {
    const two = playAll(playing(), 'h2e2 h9g7');
    const undone = ok(reply(ok(match.offer(two, 'red', 'undo', T0)), 'black', true));
    expect(match.move(undone, 'red', { move: 'h0g2', clientSeq: 2, ply: 2 }, T0)).toEqual({ ok: false, error: 'out-of-date' });
  });

  test('consent to one request never counts for another', () => {
    const first = ok(match.offer(playAll(playing(), 'h2e2 h9g7'), 'red', 'undo', T0));
    const second = ok(match.offer(playAll(first, 'h0g2'), 'red', 'draw', T0));
    expect(match.answer(second, 'black', first.offer!.id, true, T0)).toEqual({ ok: false, error: 'no-offer' });
  });

  test('time spent before an undo is agreed is still charged', () => {
    const two = playAll(playing(), 'h2e2 h9g7');
    const undone = ok(reply(ok(match.offer(two, 'red', 'undo', T0)), 'black', true, T0 + 40_000));
    expect(undone.clocks.red.mainLeft).toBe(560_000);
  });

  test('a rematch invitation ends when the one who sent it leaves', () => {
    const over = ok(match.resign(playing(), 'black', T0));
    const invited = ok(match.offer(over, 'red', 'rematch', T0));
    expect(match.disconnect(invited, 'red', T0).offer).toBeNull();
    expect(match.disconnect(invited, 'black', T0).offer).not.toBeNull();
  });

  test('a declined rematch gets its own explanation', () => {
    const over = ok(match.resign(playing(), 'black', T0));
    const declined = ok(reply(ok(match.offer(over, 'red', 'rematch', T0)), 'black', false));
    expect(match.offer(declined, 'red', 'rematch', T0)).toEqual({ ok: false, error: 'rematch-declined' });
    expect(match.snapshotFor(declined, 'red', 0, T0).declined).toBe('rematch');
    expect(match.snapshotFor(declined, 'black', 0, T0).declined).toBeNull();
  });

  test('a rematch swaps the sides and starts afresh', () => {
    const over = ok(match.resign(playAll(playing(), 'h2e2'), 'black', T0));
    expect(match.offer(playing(), 'red', 'rematch', T0)).toEqual({ ok: false, error: 'not-finished' });
    const again = ok(reply(ok(match.offer(over, 'red', 'rematch', T0)), 'black', true, T0 + 9));
    expect(match.sideOf(again, 'host')).toBe('black');
    expect(again).toMatchObject({ status: 'playing', result: null, turnStartedAt: T0 + 9 });
    expect(again.game.history).toHaveLength(0);
    expect(again.clocks.red.mainLeft).toBe(600_000);
  });

  test('a finished game takes no more moves', () => {
    const over = ok(match.resign(playing(), 'black', T0));
    expect(match.move(over, 'red', { move: 'h2e2', clientSeq: 1, ply: 0 }, T0)).toEqual({ ok: false, error: 'not-playing' });
    expect(match.resign(over, 'red', T0)).toEqual({ ok: false, error: 'not-playing' });
  });
});

test('thinking times follow the moves, through undo and rematch', () => {
  const one = ok(match.move(playing(), 'red', attempt(playing(), 'red', 'h2e2'), T0 + 8_000));
  const two = ok(match.move(one, 'black', attempt(one, 'black', 'h9g7'), T0 + 11_000));
  expect(two.thinkTimes).toEqual([8_000, 3_000]);
  const undone = ok(reply(ok(match.offer(two, 'black', 'undo', T0 + 12_000)), 'red', true, T0 + 12_000));
  expect(undone.thinkTimes).toEqual([8_000]);
});

describe('time passing', () => {
  test('the side to move loses exactly when its time is used up', () => {
    const room = playing();
    expect(match.nextDeadline(room)).toBe(T0 + 150_000);
    expect(match.tick(room, T0 + 149_999)).toBe(room);
    expect(match.tick(room, T0 + 150_000)?.result).toEqual({ winner: 'black', reason: 'timeout' });
  });

  test('the clocks stop where they were when the game ended', () => {
    expect(match.tick(playing(), T0 + 150_000)?.clocks.red).toEqual({ mainLeft: 540_000, periodsLeft: 0 });
    expect(ok(match.resign(playing(), 'black', T0 + 7_000)).clocks.red.mainLeft).toBe(593_000);
  });

  test('a player who stays away for a minute loses', () => {
    const room = match.disconnect(playing(), 'black', T0 + 1_000);
    expect(match.nextDeadline(room)).toBe(T0 + 61_000);
    expect(match.tick(room, T0 + 61_000)?.result).toEqual({ winner: 'red', reason: 'abandoned' });
  });

  test('coming back in time cancels the countdown', () => {
    const room = match.connect(match.disconnect(playing(), 'black', T0), 'black');
    expect(match.nextDeadline(room)).toBe(T0 + 150_000);
  });

  test('whoever left first loses, even if the other is briefly away', () => {
    const room = match.disconnect(match.disconnect(playing(), 'black', T0), 'red', T0 + 5);
    expect(match.tick(room, T0 + 60_000)?.result).toEqual({ winner: 'red', reason: 'abandoned' });
  });

  test('nobody wins when both players left together, as after a restart', () => {
    const room = match.disconnect(match.disconnect(playing(), 'black', T0), 'red', T0);
    expect(match.tick(room, T0 + 60_000)?.result).toEqual({ winner: null, reason: 'abandoned' });
  });

  test('an unattended waiting room and an old finished room are removed', () => {
    const left = match.disconnect(waiting(), 'red', T0);
    expect(match.tick(left, match.nextDeadline(left)!)).toBeNull();
    const over = ok(match.resign(playing(), 'red', T0));
    expect(match.tick(over, match.nextDeadline(over)!)).toBeNull();
  });
});

describe('saving', () => {
  test('a room survives serialisation, and a restart costs nobody any time', () => {
    const room = playAll(playing(), 'h2e2 h9g7', T0 + 4_000);
    const restored = match.restore(match.serialize(room), T0 + 500_000);
    expect(restored.game).toEqual(room.game);
    expect(restored.clocks).toEqual(room.clocks);
    expect(restored.turnStartedAt).toBe(T0 + 500_000);
    expect(restored.seats.red?.disconnectedAt).toBe(T0 + 500_000);
  });

  test('damaged records are rejected', () => {
    expect(() => match.restore('{"code":1}', T0)).toThrow();
  });
});

test('the snapshot shows a player nothing that identifies the opponent', () => {
  const snapshot = match.snapshotFor(playing(), 'black', 0, T0 + 3);
  expect(snapshot).toMatchObject({ code: '123456', you: 'black', moves: [], serverNow: T0 + 3, lastSeq: 0 });
  expect(JSON.stringify(snapshot)).not.toContain('"host"');
});
