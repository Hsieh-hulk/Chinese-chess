import { randomInt } from 'node:crypto';
import type { ClientPayload, ErrorCode, OfferKind } from '@xiangqi/protocol';
import type { Side } from '@xiangqi/rules';
import * as match from './match.ts';
import type { MoveAttempt, Player, Room, Transition } from './match.ts';
import type { RoomStore } from './roomStore.ts';

const CODE_LIMIT = 1_000_000;
const MAX_ACTIVE_GAMES = 3;

export type Created = { readonly ok: true; readonly code: string } | { readonly ok: false; readonly error: ErrorCode };

export type Action =
  | ({ readonly type: 'move' } & MoveAttempt)
  | { readonly type: 'resign' }
  | { readonly type: 'offer'; readonly kind: OfferKind }
  | { readonly type: 'answer'; readonly offerId: number; readonly accept: boolean };

interface RoomServiceOptions {
  readonly store: RoomStore;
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

/**
 * Owns every live room of this process. Changes are made synchronously, so two messages can never
 * interleave within a room; saving happens afterwards, in order, without holding up play.
 */
export class RoomService {
  readonly #options: RoomServiceOptions;
  readonly #rooms = new Map<string, Room>();
  readonly #timers = new Map<string, NodeJS.Timeout>();
  readonly #saves = new Map<string, Promise<void>>();
  #closed = false;

  constructor(options: RoomServiceOptions) {
    this.#options = options;
  }

  create(host: Player, { mainMinutes, side }: ClientPayload<'room:create'>): Created {
    if (this.#isBusy(host)) return { ok: false, error: 'too-many-games' };
    for (const room of this.#rooms.values()) {
      if (room.status === 'waiting' && match.sideOf(room, host.playerId)) this.#commit(room.code, null);
    }
    const hostSide: Side = side === 'random' ? (randomInt(2) === 0 ? 'red' : 'black') : side;
    const code = this.#unusedCode();
    this.#commit(code, match.createRoom({ code, host, hostSide, mainMinutes, now: Date.now() }));
    return { ok: true, code };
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
    if (!this.isSeated(player, code) && this.#isBusy(player)) return { ok: false, error: 'too-many-games' };
    return this.#settle(room, match.join(room, player, Date.now()));
  }

  act(player: Player, code: string, action: Action): Transition {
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
    for (const saved of await this.#options.store.loadAll()) {
      try {
        const room = match.restore(saved, Date.now());
        this.#rooms.set(room.code, room);
        this.#schedule(room);
      } catch (error) {
        console.error('Skipping a saved room that cannot be read', error);
      }
    }
  }

  /** Stops the clocks and waits until everything has been saved. */
  async close(): Promise<void> {
    this.#closed = true;
    this.#timers.forEach((timer) => clearTimeout(timer));
    this.#timers.clear();
    await Promise.all(this.#saves.values());
  }

  #isBusy(player: Player): boolean {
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
