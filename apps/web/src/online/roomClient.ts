import type { ClientMessageName, ClientPayload, OfferKind, RoomSnapshot } from '@xiangqi/protocol';
import { createGame, formatMove, type Game, type Move } from '@xiangqi/rules';
import type { Connection, RequestError } from './connection.ts';
import { syncGame } from './syncGame.ts';

interface PendingMove {
  readonly move: Move;
  readonly clientSeq: number;
  readonly ply: number;
}

/** Pause before asking again after a refusal that will pass. */
export const RETRY_MS = 3_000;
export const TEMPORARY: ReadonlySet<RequestError> = new Set(['too-many-requests', 'server-error']);

export interface RoomState {
  readonly phase: 'joining' | 'open' | 'failed' | 'closed';
  readonly online: boolean;
  readonly room: RoomSnapshot | null;
  readonly game: Game;
  /** Sent but not yet confirmed; the board is locked meanwhile. */
  readonly pending: PendingMove | null;
  /** Add to this device's time to get the server's. */
  readonly clockOffset: number;
  /** Why joining failed, or why the latest request was refused. */
  readonly error: RequestError | null;
}

const INITIAL: RoomState = {
  phase: 'joining', online: false, room: null, game: createGame(), pending: null, clockOffset: 0, error: null,
};

/** One player's view of one room, kept in step with the server across lost connections. */
export class RoomClient {
  readonly #connection: Connection;
  readonly #code: string;
  readonly #listeners = new Set<() => void>();
  #state = INITIAL;
  #unsubscribe: (() => void) | null = null;
  #leaveTimer: ReturnType<typeof setTimeout> | undefined;
  #retryTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(connection: Connection, code: string) {
    this.#connection = connection;
    this.#code = code;
  }

  getState = (): RoomState => this.#state;

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  start(): void {
    clearTimeout(this.#leaveTimer);
    this.#unsubscribe ??= this.#connection.subscribe({
      onConnect: () => {
        this.#update({ online: true });
        void this.#join();
      },
      onDisconnect: () => this.#update({ online: false }),
      onState: (room) => this.#receive(room),
      onWatchers: (code, watchers) => {
        const { room } = this.#state;
        if (room && code === this.#code) this.#update({ room: { ...room, watchers } });
      },
      onClosed: (code) => {
        if (code === this.#code) this.#update({ phase: 'closed', pending: null });
      },
    });
  }

  stop(): void {
    this.#unsubscribe?.();
    this.#unsubscribe = null;
    clearTimeout(this.#retryTimer);
    // React may stop and start again at once; only a real departure should reach the server.
    this.#leaveTimer = setTimeout(() => {
      if (this.#state.phase === 'open') this.#leave();
    });
  }

  #leave(): void {
    void this.#connection.request('room:leave', { code: this.#code });
  }

  playMove(move: Move): void {
    const { room, pending } = this.#state;
    if (!room || pending) return;
    this.#update({ pending: { move, clientSeq: room.lastSeq + 1, ply: room.moves.length }, error: null });
    void this.#deliverMove();
  }

  resign = (): Promise<void> => this.#send('game:resign', { code: this.#code });
  offer = (kind: OfferKind): Promise<void> => this.#send('game:offer', { code: this.#code, kind });
  answer = (offerId: number, accept: boolean): Promise<void> =>
    this.#send('game:answer', { code: this.#code, offerId, accept });

  async #send<Name extends ClientMessageName>(name: Name, payload: ClientPayload<Name>): Promise<void> {
    this.#update({ error: null });
    const reply = await this.#connection.request(name, payload);
    if (!reply.ok) this.#update({ error: reply.error });
  }

  async #join(): Promise<void> {
    const reply = await this.#connection.request('room:join', { code: this.#code });
    if (!this.#unsubscribe) {
      // The player left before the seat was confirmed.
      if (reply.ok) this.#leave();
      return;
    }
    if (reply.ok) {
      this.#update({ error: null });
      this.#receive(reply.room);
      if (this.#state.pending) void this.#deliverMove();
    } else if (TEMPORARY.has(reply.error)) {
      clearTimeout(this.#retryTimer);
      this.#retryTimer = setTimeout(() => {
        if (this.#state.online) void this.#join();
      }, RETRY_MS);
    } else if (reply.error !== 'timeout') {
      this.#update({ phase: 'failed', error: reply.error, pending: null });
    } else if (this.#state.online) {
      void this.#join();
    }
  }

  /** Repeats a move until it is answered; its number keeps the server from playing it twice. */
  async #deliverMove(): Promise<void> {
    const { pending } = this.#state;
    if (!pending) return;
    const { move, clientSeq, ply } = pending;
    const reply = await this.#connection.request('game:move', {
      code: this.#code, move: formatMove(move), clientSeq, ply,
    });
    if (this.#state.pending !== pending) return;
    if (reply.ok) this.#update({ pending: null });
    else if (reply.error !== 'timeout') this.#update({ pending: null, error: reply.error });
    else if (this.#state.online) void this.#deliverMove();
    // Otherwise joining again after the reconnect sends it once more.
  }

  #receive(room: RoomSnapshot): void {
    if (room.code !== this.#code) return;
    const { pending } = this.#state;
    const game = this.#readGame(room);
    if (!game) return;
    // Keep waiting only while the move is unanswered and still fits the position.
    const isPending =
      room.status === 'playing' && room.lastSeq < (pending?.clientSeq ?? 0) && room.moves.length === pending?.ply;
    this.#update({
      phase: 'open',
      room,
      game,
      pending: isPending ? pending : null,
      clockOffset: room.serverNow - Date.now(),
    });
  }

  /** Fails only when this page runs older rules than the server. */
  #readGame(room: RoomSnapshot): Game | null {
    try {
      return syncGame(this.#state.game, room.moves);
    } catch (error) {
      console.error('Cannot follow the game', error);
      this.#update({ phase: 'failed', error: 'bad-request', pending: null });
      return null;
    }
  }

  #update(change: Partial<RoomState>): void {
    this.#state = { ...this.#state, ...change };
    this.#listeners.forEach((listener) => listener());
  }
}
