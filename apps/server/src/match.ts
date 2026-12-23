import { randomUUID } from 'node:crypto';
import {
  chargeTurn, newClock, turnAllowance, VARIANTS,
  type Clock, type ErrorCode, type MatchResult, type Offer, type OfferKind, type PlayerView, type RoomSnapshot,
  type TimeControl, type Variant, type WatchSnapshot,
} from '@xiangqi/protocol';
import { formatDeal, opponentOf, type Side } from '@xiangqi/rules';
import { z } from 'zod';
import type { RatingChange } from './rating.ts';
import { newTable, playOn, recordOf, restoreTable, takeBack, type Table } from './table.ts';

const MINUTE = 60_000;
export const GRACE_MS = MINUTE;
/** Long, because a host often leaves the page to send the invitation. */
const EMPTY_WAITING_ROOM_MS = 10 * MINUTE;
const FINISHED_ROOM_MS = 30 * MINUTE;
const STEP_MS = MINUTE;
const BYOYOMI_MS = 30_000;
const BYOYOMI_PERIODS = 3;
const RANKED_MINUTES = 10;

export interface Player {
  readonly playerId: string;
  readonly name: string;
}

export interface Seat extends Player {
  /** Rating at the start of a ranked game. */
  readonly rating: number | null;
  readonly disconnectedAt: number | null;
  readonly lastSeq: number;
}

type BySide<T> = Readonly<Record<Side, T>>;

interface RoomState {
  readonly code: string;
  readonly matchId: string;
  readonly ranked: boolean;
  readonly status: RoomSnapshot['status'];
  readonly control: TimeControl;
  readonly seats: BySide<Seat | null>;
  readonly clocks: BySide<Clock>;
  readonly startedAt: number;
  readonly turnStartedAt: number;
  /** Milliseconds spent on each move of the game. */
  readonly thinkTimes: readonly number[];
  readonly offer: Offer | null;
  readonly offersMade: number;
  /** The last declined offer per side, with the number of plies played by then. */
  readonly declined: BySide<{ readonly kind: OfferKind; readonly ply: number } | null>;
  readonly result: MatchResult | null;
  readonly finishedAt: number | null;
  /** Whether the result has reached the database. */
  readonly recorded: boolean;
  readonly ratingChange: RatingChange | null;
}

export type Room = RoomState & Table;

export type Transition = { readonly ok: true; readonly room: Room } | { readonly ok: false; readonly error: ErrorCode };

const ok = (room: Room): Transition => ({ ok: true, room });
const fail = (error: ErrorCode): Transition => ({ ok: false, error });

const newSeat = ({ playerId, name }: Player): Seat => ({
  playerId, name, rating: null, disconnectedAt: null, lastSeq: 0,
});

const timeControl = (mainMinutes: number): TimeControl => ({
  mainMs: mainMinutes * MINUTE, stepMs: STEP_MS, byoyomiMs: BYOYOMI_MS, periods: BYOYOMI_PERIODS,
});

const freshBoard = (control: TimeControl, variant: Variant) => ({
  ...newTable(variant),
  matchId: randomUUID(),
  clocks: { red: newClock(control), black: newClock(control) },
  thinkTimes: [],
  offer: null,
  declined: { red: null, black: null },
  result: null,
  finishedAt: null,
  recorded: false,
  ratingChange: null,
});

export function createRoom(options: {
  code: string;
  host: Player;
  hostSide: Side;
  mainMinutes: number;
  variant?: Variant | undefined;
  now: number;
}): Room {
  const control = timeControl(options.mainMinutes);
  const host = newSeat(options.host);
  return {
    code: options.code,
    ranked: false,
    status: 'waiting',
    control,
    seats: options.hostSide === 'red' ? { red: host, black: null } : { red: null, black: host },
    startedAt: options.now,
    turnStartedAt: options.now,
    offersMade: 0,
    ...freshBoard(control, options.variant ?? 'xiangqi'),
  };
}

export interface Contender {
  readonly player: Player;
  readonly rating: number;
}

/** A ranked game between two players who have been matched but have yet to arrive. */
export function createRankedRoom(options: { code: string; red: Contender; black: Contender; now: number }): Room {
  const control = timeControl(RANKED_MINUTES);
  const seat = ({ player, rating }: Contender): Seat => ({ ...newSeat(player), rating, disconnectedAt: options.now });
  return {
    code: options.code,
    ranked: true,
    status: 'playing',
    control,
    seats: { red: seat(options.red), black: seat(options.black) },
    startedAt: options.now,
    turnStartedAt: options.now,
    offersMade: 0,
    ...freshBoard(control, 'xiangqi'),
  };
}

export const markRecorded = (room: Room, ratingChange: RatingChange | null): Room => ({
  ...room, recorded: true, ratingChange,
});

export function sideOf(room: Room, playerId: string): Side | null {
  if (room.seats.red?.playerId === playerId) return 'red';
  return room.seats.black?.playerId === playerId ? 'black' : null;
}

export function join(room: Room, player: Player, now: number): Transition {
  if (sideOf(room, player.playerId)) return ok(room);
  const free: Side | null = !room.seats.red ? 'red' : !room.seats.black ? 'black' : null;
  if (!free) return fail('room-full');
  const seats = { ...room.seats, [free]: newSeat(player) };
  return ok({ ...room, status: 'playing', seats: restartGrace(seats, now), startedAt: now, turnStartedAt: now });
}

/** An absence from before the game began must not count against the player. */
function restartGrace(seats: BySide<Seat | null>, now: number): BySide<Seat | null> {
  const restart = (seat: Seat | null) => (seat?.disconnectedAt ? { ...seat, disconnectedAt: now } : seat);
  return { red: restart(seats.red), black: restart(seats.black) };
}

const finish = (room: Room, result: MatchResult, now: number): Room => ({
  ...stopClock(room, now), status: 'finished', result, offer: null, finishedAt: now,
});

/** Charges the side to move for the time since its turn began. */
function stopClock(room: Room, now: number): Room {
  const side = room.game.position.turn;
  const clock = chargeTurn(room.clocks[side], room.control, now - room.turnStartedAt);
  return { ...room, clocks: { ...room.clocks, [side]: clock }, turnStartedAt: now };
}

const updateSeat = (room: Room, side: Side, change: Partial<Seat>): Room => {
  const seat = room.seats[side];
  return seat ? { ...room, seats: { ...room.seats, [side]: { ...seat, ...change } } } : room;
};

export interface MoveAttempt {
  readonly move: string;
  readonly clientSeq: number;
  /** Moves on the board when the player chose this one. */
  readonly ply: number;
}

export function move(room: Room, side: Side, { move: text, clientSeq, ply }: MoveAttempt, now: number): Transition {
  // A resend after a lost acknowledgement: the move has been dealt with already.
  if (clientSeq <= (room.seats[side]?.lastSeq ?? 0)) return ok(room);
  if (room.status !== 'playing') return fail('not-playing');
  if (room.game.position.turn !== side) return fail('not-your-turn');
  // The board has changed since, for example because an undo was agreed.
  if (ply !== room.game.history.length) return fail('out-of-date');

  const current = tick(room, now);
  if (current?.status !== 'playing') return current ? ok(current) : fail('room-not-found');

  const table = playOn(room, text);
  if (!table) return fail('illegal-move');

  const played: Room = {
    ...updateSeat(stopClock(room, now), side, { lastSeq: clientSeq }),
    ...table,
    thinkTimes: [...room.thinkTimes, Math.max(0, now - room.turnStartedAt)],
    offer: null,
  };
  return ok(table.game.result ? finish(played, table.game.result, now) : played);
}

export function resign(room: Room, side: Side, now: number): Transition {
  if (room.status !== 'playing') return fail('not-playing');
  return ok(finish(room, { winner: opponentOf(side), reason: 'resign' }, now));
}

/** Plies to take back so that it is `side`'s turn again, before their latest move. */
const pliesToUndo = (room: Room, side: Side): number => (room.game.position.turn === side ? 2 : 1);

/** The last kind of request this side was refused, until it has moved again. */
function standingRefusal(room: Room, side: Side): OfferKind | null {
  const declined = room.declined[side];
  if (!declined) return null;
  const hasMovedSince = room.game.history.slice(declined.ply).some((entry) => entry.side === side);
  return hasMovedSince ? null : declined.kind;
}

export function offer(room: Room, side: Side, kind: OfferKind, now: number): Transition {
  if (kind === 'rematch' && room.status !== 'finished') return fail('not-finished');
  if (kind !== 'rematch' && room.status !== 'playing') return fail('not-playing');
  if (room.ranked && kind !== 'draw') return fail('not-in-ranked');
  if (room.variant === 'dark' && kind === 'undo') return fail('not-in-dark');
  // Both sides asking for the same thing is an agreement.
  if (room.offer?.kind === kind && room.offer.from !== side && kind !== 'undo') {
    return answer(room, side, room.offer.id, true, now);
  }
  if (room.offer) return fail('offer-pending');
  const plies = room.game.history.length;
  if (kind === 'undo' && plies < pliesToUndo(room, side)) return fail('nothing-to-undo');
  const refused = standingRefusal(room, side);
  if (refused && kind === 'rematch' && refused === 'rematch') return fail('rematch-declined');
  if (refused && kind !== 'rematch') return fail('offer-declined');
  const id = room.offersMade + 1;
  return ok({ ...room, offer: { id, kind, from: side }, offersMade: id });
}

function accept(room: Room, { kind, from }: Offer, now: number): Room {
  if (kind === 'draw') return finish(room, { winner: null, reason: 'agreement' }, now);
  if (kind === 'undo') {
    const table = takeBack(room, pliesToUndo(room, from));
    const thinkTimes = room.thinkTimes.slice(0, table.game.history.length);
    return { ...stopClock(room, now), ...table, thinkTimes, offer: null, declined: { red: null, black: null } };
  }
  return {
    ...room,
    ...freshBoard(room.control, room.variant),
    status: 'playing',
    seats: restartGrace({ red: room.seats.black, black: room.seats.red }, now),
    startedAt: now,
    turnStartedAt: now,
  };
}

export function answer(room: Room, side: Side, offerId: number, accepted: boolean, now: number): Transition {
  const pending = room.offer;
  if (!pending || pending.from === side || pending.id !== offerId) return fail('no-offer');
  if (accepted) return ok(accept(room, pending, now));
  const declined = { kind: pending.kind, ply: room.game.history.length };
  return ok({ ...room, offer: null, declined: { ...room.declined, [pending.from]: declined } });
}

export function disconnect(room: Room, side: Side, now: number): Room {
  if (room.seats[side]?.disconnectedAt != null) return room;
  // Nobody should start a rematch against someone who has gone.
  const isInviting = room.offer?.kind === 'rematch' && room.offer.from === side;
  return updateSeat(isInviting ? { ...room, offer: null } : room, side, { disconnectedAt: now });
}

export const connect = (room: Room, side: Side): Room =>
  room.seats[side]?.disconnectedAt == null ? room : updateSeat(room, side, { disconnectedAt: null });

const clockDeadline = (room: Room): number =>
  room.turnStartedAt + turnAllowance(room.clocks[room.game.position.turn], room.control);

const seatDeadline = (seat: Seat | null, allowance: number): number =>
  seat?.disconnectedAt == null ? Infinity : seat.disconnectedAt + allowance;

/** When `tick` will next have something to do, or null if only a player can change the room. */
export function nextDeadline(room: Room): number | null {
  const deadline = {
    waiting: () => Math.min(...Object.values(room.seats).map((seat) => seatDeadline(seat, EMPTY_WAITING_ROOM_MS))),
    playing: () =>
      Math.min(clockDeadline(room), seatDeadline(room.seats.red, GRACE_MS), seatDeadline(room.seats.black, GRACE_MS)),
    finished: () => (room.finishedAt ?? 0) + FINISHED_ROOM_MS,
  }[room.status]();
  return Number.isFinite(deadline) ? deadline : null;
}

/** Applies whatever the passing of time has caused. Null means the room is to be removed. */
export function tick(room: Room, now: number): Room | null {
  const deadline = nextDeadline(room);
  if (deadline === null || now < deadline) return room;
  if (room.status !== 'playing') return null;
  if (deadline === clockDeadline(room)) {
    return finish(room, { winner: opponentOf(room.game.position.turn), reason: 'timeout' }, now);
  }
  const isRedOut = deadline === seatDeadline(room.seats.red, GRACE_MS);
  const isBlackOut = deadline === seatDeadline(room.seats.black, GRACE_MS);
  const winner = isRedOut && isBlackOut ? null : isRedOut ? 'black' : 'red';
  return finish(room, { winner, reason: 'abandoned' }, now);
}

function playerView(room: Room, side: Side): PlayerView | null {
  const seat = room.seats[side];
  if (!seat) return null;
  return { name: seat.name, rating: seat.rating, absentUntil: seat.disconnectedAt === null ? null : seat.disconnectedAt + GRACE_MS };
}

export const watchSnapshot = (room: Room, watchers: number, now: number): WatchSnapshot => ({
  code: room.code,
  matchId: room.matchId,
  variant: room.variant,
  ranked: room.ranked,
  status: room.status,
  players: { red: playerView(room, 'red'), black: playerView(room, 'black') },
  control: room.control,
  clocks: room.clocks,
  turnStartedAt: room.turnStartedAt,
  serverNow: now,
  moves: recordOf(room),
  result: room.result,
  ratingChange: room.ratingChange,
  watchers,
});

export const snapshotFor = (room: Room, side: Side, watchers: number, now: number): RoomSnapshot => ({
  ...watchSnapshot(room, watchers, now),
  you: side,
  offer: room.offer,
  declined: standingRefusal(room, side),
  lastSeq: room.seats[side]?.lastSeq ?? 0,
});

const bySide = <T extends z.ZodType>(schema: T) => z.object({ red: schema, black: schema });
const sideSchema = z.enum(['red', 'black']);
const offerKind = z.enum(['draw', 'undo', 'rematch']);

const savedRoom = z.object({
  code: z.string(),
  matchId: z.string(),
  // Rooms saved by an older server have neither.
  variant: z.enum(VARIANTS).default('xiangqi'),
  deal: z.string().nullable().default(null),
  ranked: z.boolean(),
  startedAt: z.number(),
  recorded: z.boolean(),
  ratingChange: bySide(z.number()).nullable(),
  status: z.enum(['waiting', 'playing', 'finished']),
  control: z.object({ mainMs: z.number(), stepMs: z.number(), byoyomiMs: z.number(), periods: z.number() }),
  seats: bySide(
    z.object({
      playerId: z.string(), name: z.string(), rating: z.number().nullable(), disconnectedAt: z.number().nullable(), lastSeq: z.number(),
    }).nullable(),
  ),
  moves: z.array(z.string()),
  thinkTimes: z.array(z.number()),
  clocks: bySide(z.object({ mainLeft: z.number(), periodsLeft: z.number() })),
  offer: z.object({ id: z.number(), kind: offerKind, from: sideSchema }).nullable(),
  offersMade: z.number(),
  declined: bySide(z.object({ kind: offerKind, ply: z.number() }).nullable()),
  result: z.object({
    winner: sideSchema.nullable(),
    reason: z.enum([
      'checkmate', 'stalemate', 'perpetual-check', 'perpetual-chase', 'repetition', 'move-limit',
      'insufficient-material', 'all-captured', 'idle-limit', 'timeout', 'resign', 'agreement', 'abandoned',
    ]),
  }).nullable(),
  finishedAt: z.number().nullable(),
});

export function serialize(room: Room): string {
  // The schema keeps exactly what `restore` needs; the game itself is stored as its moves.
  return JSON.stringify(savedRoom.parse({ ...room, moves: recordOf(room), deal: room.deal && formatDeal(room.deal) }));
}

/**
 * Rebuilds a room after a server restart. Nobody is connected yet, and the downtime is nobody's
 * fault, so the running turn and every absence start again from `now`.
 */
export function restore(text: string, now: number): Room {
  const { moves, seats, variant, deal, ...saved } = savedRoom.parse(JSON.parse(text));
  const absent = (seat: Seat | null) => seat && { ...seat, disconnectedAt: now };
  return {
    ...saved,
    seats: { red: absent(seats.red), black: absent(seats.black) },
    ...restoreTable(variant, moves, deal),
    turnStartedAt: now,
  };
}
