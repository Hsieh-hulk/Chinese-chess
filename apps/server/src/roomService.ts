import { randomInt } from 'node:crypto';
import type { ClientPayload, ErrorCode, OfferKind } from '@xiangqi/protocol';
import type { Side } from '@xiangqi/rules';
import * as match from './match.ts';
import type { Contender, MoveAttempt, Player, Room, Transition } from './match.ts';
import type { FinishedMatch, Records } from './records.ts';
import type { RoomStore } from './roomStore.ts';
import { recordOf } from './table.ts';

const CODE_LIMIT = 1_000_000;
const MAX_ACTIVE_GAMES = 3;
const RECORD_RETRY_MS = 5_000;

export type Recorder = Records['recordMatch'];

export type Created = { readonly ok: true; readonly code: string } | { readonly ok: false; readonly error: ErrorCode };

export type Action =
  | ({ readonly type: 'move' } & MoveAttempt)
  | { readonly type: 'resign' }
  | { readonly type: 'offer'; readonly kind: OfferKind }
  | { readonly type: 'answer'; readonly offerId: number; readonly accept: boolean };

interface RoomServiceOptions {
  readonly store: RoomStore;
  /** Saves a finished match for good. It may be called again for the same match. */
  readonly record: Recorder;
  /** Called after every change; null means the room is gone. */
  readonly publish: (code: string, room: Room | null) => void;
}

function applyAction(room: Room, side: Side, action: Action, now: number): Transition {
  switch (action.type) {
    case 'move':
      return match.move(room, side, action, now);
    case 'resign':
      return match.resign(room, side, now);
    case 'offer':
      return match.offer(room, side, action.kind, now);
    case 'answer':
      return match.answer(room, side, action.offerId, action.accept, now);
  }
}

const toPlayer = ({ playerId, name }: Player): Player => ({ playerId, name });

/** What is left to record of a room, if anything. */
function unrecordedMatch(room: Room): FinishedMatch | null {
  const { red, black } = room.seats;
  if (room.recorded || !room.result || !red || !black) return null;
  const moves = recordOf(room);
  if (moves.length === 0 && !room.ranked) return null;
  return {
    id: room.matchId,
    variant: room.variant,
    ranked: room.ranked,
    red: toPlayer(red),
    black: toPlayer(black),
    result: room.result,
    moves,
    thinkTimes: room.thinkTimes,
    startedAt: room.startedAt,
    endedAt: room.finishedAt ?? Date.now(),
  };
}

/**
 * Owns every live room of this process. Changes are made synchronously, so two messages can never
 * interleave within a room; saving happens afterwards, in order, without holding up play.
 */
export class RoomService {
  readonly #options: RoomServiceOptions;
  readonly #rooms = new Map<string, Room>();
  readonly #timers = new Map<string, NodeJS.Timeout>();
  readonly #saves = new Map<string, Promise<void>>();
  /** Matches on their way to the database, by match id. */
  readonly #recordings = new Map<string, Promise<void>>();
  readonly #retries = new Set<NodeJS.Timeout>();
  #closed = false;

  constructor(options: RoomServiceOptions) {
    this.#options = options;
  }

  create(host: Player, { mainMinutes, side, variant }: ClientPayload<'room:create'>): Created {
    if (this.isBusy(host)) return { ok: false, error: 'too-many-games' };
    for (const room of this.#rooms.values()) {
      if (room.status === 'waiting' && match.sideOf(room, host.playerId)) this.#commit(room.code, null);
    }
    const hostSide: Side = side === 'random' ? (randomInt(2) === 0 ? 'red' : 'black') : side;
    const code = this.#unusedCode();
    this.#commit(code, match.createRoom({ code, host, hostSide, mainMinutes, variant, now: Date.now() }));
    return { ok: true, code };
  }

  /** Opens a ranked game for two matched players, who get a minute to arrive. */
  createRanked(first: Contender, second: Contender): string {
    const [red, black] = randomInt(2) === 0 ? [first, second] : [second, first];
    const code = this.#unusedCode();
    this.#commit(code, match.createRankedRoom({ code, red, black, now: Date.now() }));
    return code;
  }

  /** Code of the ranked game this player is in the middle of. */
  rankedGameOf(player: Player): string | null {
    const games = [...this.#rooms.values()];
    const current = games.find((room) => room.ranked && room.status === 'playing' && match.sideOf(room, player.playerId));
    return current?.code ?? null;
  }

  /** Ranked games in progress, strongest players first. */
  rankedGames(limit: number): Room[] {
    const strength = (room: Room) => (room.seats.red?.rating ?? 0) + (room.seats.black?.rating ?? 0);
    return [...this.#rooms.values()]
      .filter((room) => room.ranked && room.status === 'playing')
      .sort((a, b) => strength(b) - strength(a))
      .slice(0, limit);
  }

  /** Whether this player already has a seat in the room. */
  isSeated(player: Player, code: string): boolean {
    const room = this.#rooms.get(code);
    return room !== undefined && match.sideOf(room, player.playerId) !== null;
  }

  find(code: string): Room | undefined {
    return this.#rooms.get(code);
  }

  join(player: Player, code: string): Transition {
    const room = this.#rooms.get(code);
    if (!room) return { ok: false, error: 'room-not-found' };
    if (!this.isSeated(player, code) && this.isBusy(player)) return { ok: false, error: 'too-many-games' };
    return this.#settle(room, match.join(room, player, Date.now()));
  }

  act(player: Player, code: string, action: Action): Transition {
    // Anything accepted now would be missing from what the next server reads.
    if (this.#closed) return { ok: false, error: 'server-error' };
    const room = this.#rooms.get(code);
    if (!room) return { ok: false, error: 'room-not-found' };
    const side = match.sideOf(room, player.playerId);
    if (!side) return { ok: false, error: 'not-in-room' };
    return this.#settle(room, applyAction(room, side, action, Date.now()));
  }

  /** Leaving a room nobody has joined closes it; otherwise it counts as going offline. */
  leave(player: Player, code: string): void {
    const room = this.#rooms.get(code);
    if (!room || !match.sideOf(room, player.playerId)) return;
    if (room.status === 'waiting') this.#commit(code, null);
    else this.disconnected(player.playerId, code);
  }

  connected(playerId: string, code: string): void {
    this.#updatePresence(playerId, code, match.connect);
  }

  disconnected(playerId: string, code: string): void {
    this.#updatePresence(playerId, code, (room, side) => match.disconnect(room, side, Date.now()));
  }

  async restoreAll(): Promise<void> {
    const { store } = this.#options;
    const [savedRooms, savedMatches] = await Promise.all([store.loadAll(), store.loadMatches()]);
    for (const saved of savedRooms) {
      try {
        const room = match.restore(saved, Date.now());
        this.#rooms.set(room.code, room);
        this.#schedule(room);
        this.#record(room);
      } catch (error) {
        console.error('Skipping a saved room that cannot be read', error);
      }
    }
    // Their rooms may be gone or in the middle of a rematch by now.
    for (const saved of savedMatches) {
      const finished = JSON.parse(saved) as FinishedMatch;
      if (!this.#recordings.has(finished.id)) this.#sendRecord(null, finished);
    }
  }

  /** Stops the clocks and waits until everything has been saved. */
  async close(): Promise<void> {
    this.#closed = true;
    this.#timers.forEach((timer) => clearTimeout(timer));
    this.#timers.clear();
    this.#retries.forEach((timer) => clearTimeout(timer));
    await Promise.all(this.#recordings.values());
    await Promise.all(this.#saves.values());
  }

  /** Whether this player is in as many unfinished games as allowed. */
  isBusy(player: Player): boolean {
    const games = [...this.#rooms.values()].filter(
      (room) => room.status === 'playing' && match.sideOf(room, player.playerId),
    );
    return games.length >= MAX_ACTIVE_GAMES;
  }

  #unusedCode(): string {
    for (;;) {
      const code = String(randomInt(CODE_LIMIT)).padStart(6, '0');
      if (!this.#rooms.has(code)) return code;
    }
  }

  #settle(before: Room, transition: Transition): Transition {
    if (transition.ok && transition.room !== before) this.#commit(before.code, transition.room);
    return transition;
  }

  #updatePresence(playerId: string, code: string, update: (room: Room, side: Side) => Room): void {
    const room = this.#rooms.get(code);
    const side = room && match.sideOf(room, playerId);
    if (this.#closed || !side) return;
    const updated = update(room, side);
    if (updated !== room) this.#commit(code, updated);
  }

  #commit(code: string, room: Room | null): void {
    if (room) this.#rooms.set(code, room);
    else this.#rooms.delete(code);
    this.#schedule(room, code);
    this.#save(code, room);
    this.#options.publish(code, room);
    if (room) this.#record(room);
  }

  #record(room: Room): void {
    const finished = unrecordedMatch(room);
    if (!finished || this.#recordings.has(finished.id)) return;
    // Set aside first, so that neither a rematch nor a restart can lose it.
    this.#options.store
      .saveMatch(finished.id, JSON.stringify(finished))
      .catch((error: unknown) => console.error(`Could not set match ${finished.id} aside`, error));
    this.#sendRecord(room.code, finished);
  }

  /** Keeps trying, since the match is a value of its own that outlives a rematch or the room. */
  #sendRecord(code: string | null, finished: FinishedMatch): void {
    const sending = this.#options.record(finished).then(
      async (ratingChange) => {
        this.#recordings.delete(finished.id);
        const room = this.#rooms.get(code ?? '');
        if (code !== null && room?.matchId === finished.id) this.#commit(code, match.markRecorded(room, ratingChange));
        await this.#options.store
          .removeMatch(finished.id)
          .catch((error: unknown) => console.error(`Could not clear match ${finished.id}`, error));
      },
      (error: unknown) => {
        console.error(`Could not record match ${finished.id}`, error);
        if (this.#closed) return;
        const retry = setTimeout(() => {
          this.#retries.delete(retry);
          this.#sendRecord(code, finished);
        }, RECORD_RETRY_MS);
        this.#retries.add(retry);
      },
    );
    this.#recordings.set(finished.id, sending);
  }

  #schedule(room: Room | null, code: string = room?.code ?? ''): void {
    clearTimeout(this.#timers.get(code));
    this.#timers.delete(code);
    const deadline = room && match.nextDeadline(room);
    if (deadline === null || this.#closed) return;
    this.#timers.set(code, setTimeout(() => this.#wake(code), Math.max(0, deadline - Date.now())));
  }

  #wake(code: string): void {
    const room = this.#rooms.get(code);
    if (!room) return;
    const next = match.tick(room, Date.now());
    // Timers can fire a moment early; look again when the time has really come.
    if (next === room) this.#schedule(room);
    else this.#commit(code, next);
  }

  #save(code: string, room: Room | null): void {
    const { store } = this.#options;
    const write = () => (room ? store.save(code, match.serialize(room)) : store.remove(code));
    const saving = (this.#saves.get(code) ?? Promise.resolve())
      .then(write)
      .catch((error: unknown) => console.error(`Could not save room ${code}`, error))
      .finally(() => {
        if (this.#saves.get(code) === saving) this.#saves.delete(code);
      });
    this.#saves.set(code, saving);
  }
}
