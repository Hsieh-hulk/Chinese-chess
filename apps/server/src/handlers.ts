import type {
  ClientMessageName, ClientPayload, ClientToServerEvents, ErrorCode, Reply, ReplyData, ServerToClientEvents,
} from '@xiangqi/protocol';
import { PLAYER_PHRASES, WATCHER_PHRASES } from '@xiangqi/protocol';
import { clientMessages } from '@xiangqi/protocol/validation';
import type { DefaultEventsMap, Server, Socket } from 'socket.io';
import { sideOf, snapshotFor, watchSnapshot, type Player, type Room, type Transition } from './match.ts';
import type { Matchmaker } from './matchmaker.ts';
import type { RateLimiter } from './rateLimiter.ts';
import type { Records } from './records.ts';
import type { RoomService } from './roomService.ts';
import type { WatcherCounts } from './watcherCounts.ts';

export interface SocketData {
  player: Player;
  token: string;
  address: string;
  /** Rooms this connection is watching. */
  codes: Set<string>;
  /** Games this connection follows as a visitor. */
  watching: Set<string>;
  /** Counts entering and leaving the queue, to notice a change of mind while waiting. */
  queueIntent: number;
}

export type GameServer = Server<ClientToServerEvents, ServerToClientEvents, DefaultEventsMap, SocketData>;
export type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, DefaultEventsMap, SocketData>;

export interface Limits {
  /** Per connection, for everything. */
  readonly messages: RateLimiter;
  /** Per address, for everything, so that opening more connections does not help. */
  readonly traffic: RateLimiter;
  /** Per player, for phrases. */
  readonly phrases: RateLimiter;
  /** Per address and per room, for the phrases of visitors, whose identities are free. */
  readonly crowd: RateLimiter;
  /** Per address, for creating rooms and trying codes that do not work. */
  readonly rooms: RateLimiter;
}

export interface Services {
  readonly io: GameServer;
  readonly rooms: RoomService;
  readonly matchmaker: Matchmaker;
  readonly records: Records;
  readonly limits: Limits;
  readonly watcherCounts: WatcherCounts;
  readonly hasGoogle: boolean;
}

type Answer<Name extends ClientMessageName> = Reply<ReplyData[Name]>;
type Handler<Name extends ClientMessageName> = (payload: ClientPayload<Name>) => Answer<Name> | Promise<Answer<Name>>;
type Handlers = { readonly [Name in ClientMessageName]: Handler<Name> };

export const roomChannel = (code: string, playerId: string): string => `${code}:${playerId}`;
export const watchChannel = (code: string): string => `watch:${code}`;
export const queueChannel = (playerId: string): string => `queue:${playerId}`;

const countIn = (io: GameServer, channel: string): number => io.sockets.adapter.rooms.get(channel)?.size ?? 0;
const isWatched = (io: GameServer, channel: string): boolean => countIn(io, channel) > 0;

const playerIdsOf = (room: Room): string[] => Object.values(room.seats).flatMap((seat) => (seat ? [seat.playerId] : []));

/** Sends a room to its players and visitors, each in the version meant for them. */
export function publishRoom(io: GameServer, room: Room): void {
  const now = Date.now();
  const watchers = countIn(io, watchChannel(room.code));
  for (const id of playerIdsOf(room)) {
    const side = sideOf(room, id);
    if (side) io.to(roomChannel(room.code, id)).emit('room:state', snapshotFor(room, side, watchers, now));
  }
  if (watchers > 0) io.to(watchChannel(room.code)).emit('watch:state', watchSnapshot(room, watchers, now));
}
const failure = (error: ErrorCode) => ({ ok: false, error }) as const;
const acknowledge = (transition: Transition): Reply => (transition.ok ? { ok: true } : transition);

function createRoomHandlers({ io, rooms, limits }: Services, socket: GameSocket) {
  const { player, codes, address } = socket.data;

  const watch = (code: string) => {
    codes.add(code);
    void socket.join(roomChannel(code, player.playerId));
    rooms.connected(player.playerId, code);
  };

  return {
    'room:create': (options) => {
      if (!limits.rooms.take(address)) return failure('too-many-requests');
      const created = rooms.create(player, options);
      if (created.ok) watch(created.code);
      return created;
    },
    'room:join': ({ code }) => {
      const isReturning = rooms.isSeated(player, code);
      if (!isReturning && limits.rooms.isExhausted(address)) return failure('too-many-requests');
      const joined = rooms.join(player, code);
      if (!joined.ok) {
        // Identities are free, so guesses are counted per address. Returning players are not.
        limits.rooms.take(address);
        return joined;
      }
      watch(code);
      // Read the room again: watching it has just marked this player as present.
      const room = rooms.find(code);
      const side = room && sideOf(room, player.playerId);
      return side ? { ok: true, room: snapshotFor(room, side, countIn(io, watchChannel(code)), Date.now()) } : failure('room-not-found');
    },
    'room:leave': ({ code }) => {
      codes.delete(code);
      void socket.leave(roomChannel(code, player.playerId));
      if (!isWatched(io, roomChannel(code, player.playerId))) rooms.leave(player, code);
      return { ok: true };
    },
    'game:move': ({ code, ...move }) => acknowledge(rooms.act(player, code, { type: 'move', ...move })),
    'game:resign': ({ code }) => acknowledge(rooms.act(player, code, { type: 'resign' })),
    'game:offer': ({ code, kind }) => acknowledge(rooms.act(player, code, { type: 'offer', kind })),
    'game:answer': ({ code, ...answer }) => acknowledge(rooms.act(player, code, { type: 'answer', ...answer })),
  } satisfies Partial<Handlers>;
}

const LIVE_GAMES = 20;

/** Lets everyone in a room know how many are watching. */
export function announceWatchers(io: GameServer, room: Room): void {
  const count = { code: room.code, watchers: countIn(io, watchChannel(room.code)) };
  const channels = playerIdsOf(room).map((id) => roomChannel(room.code, id));
  io.to([...channels, watchChannel(room.code)]).emit('watch:count', count);
}

function createWatchHandlers({ io, rooms, limits, watcherCounts }: Services, socket: GameSocket) {
  const { player, watching, address } = socket.data;

  return {
    'watch:list': () => {
      const view = (seat: Room['seats']['red']) => ({ name: seat?.name ?? '', rating: seat?.rating ?? 0 });
      const games = rooms.rankedGames(LIVE_GAMES).map((room) => ({
        code: room.code,
        red: view(room.seats.red),
        black: view(room.seats.black),
        plies: room.game.history.length,
        watchers: countIn(io, watchChannel(room.code)),
      }));
      return { ok: true, games };
    },
    'watch:join': ({ code }) => {
      if (limits.rooms.isExhausted(address)) return failure('too-many-requests');
      const room = rooms.find(code);
      if (!room || room.status === 'waiting') {
        limits.rooms.take(address);
        return failure('room-not-found');
      }
      if (sideOf(room, player.playerId)) return failure('is-playing');
      if (!watching.has(code)) {
        watching.add(code);
        void socket.join(watchChannel(code));
        watcherCounts.changed(code);
      }
      return { ok: true, room: watchSnapshot(room, countIn(io, watchChannel(code)), Date.now()) };
    },
    'watch:leave': ({ code }) => {
      if (watching.delete(code)) {
        void socket.leave(watchChannel(code));
        watcherCounts.changed(code);
      }
      return { ok: true };
    },
    'chat:say': ({ code, phrase }) => {
      const room = rooms.find(code);
      if (!room) return failure('room-not-found');
      const side = sideOf(room, player.playerId);
      if (!side && !watching.has(code)) return failure('not-in-room');
      if (!(phrase in (side ? PLAYER_PHRASES : WATCHER_PHRASES))) return failure('bad-request');
      const isCrowded = !side && !(limits.crowd.take(`address ${address}`) && limits.crowd.take(`room ${code}`));
      if (isCrowded || !limits.phrases.take(player.playerId)) return failure('too-many-requests');
      const said = { code, from: side ?? 'watcher', phrase } as const;
      io.to(watchChannel(code)).emit('chat:said', said);
      // Visitors could give advice, so the players do not hear them.
      if (side) for (const id of playerIdsOf(room)) io.to(roomChannel(code, id)).emit('chat:said', said);
      return { ok: true };
    },
  } satisfies Partial<Handlers>;
}

function createPlayerHandlers({ io, rooms, matchmaker, records, hasGoogle }: Services, socket: GameSocket) {
  const { player } = socket.data;

  return {
    'queue:join': async () => {
      const intent = ++socket.data.queueIntent;
      const { rating } = await records.profile(player);
      const current = rooms.rankedGameOf(player);
      if (current) return { ok: true, rating, code: current };
      if (rooms.isBusy(player)) return failure('too-many-games');
      // The player may have cancelled or left while the rating was being read.
      if (!socket.connected || intent !== socket.data.queueIntent) return { ok: true, rating, code: null };
      void socket.join(queueChannel(player.playerId));
      matchmaker.add(player, rating);
      return { ok: true, rating, code: null };
    },
    'queue:leave': () => {
      socket.data.queueIntent += 1;
      void socket.leave(queueChannel(player.playerId));
      if (!isWatched(io, queueChannel(player.playerId))) matchmaker.remove(player.playerId);
      return { ok: true, code: rooms.rankedGameOf(player) };
    },
    'profile:get': async () => {
      const profile = await records.profile(player);
      const isLinked = await records.isLinked(player.playerId);
      return { ok: true, profile: { ...profile, google: isLinked ? 'linked' : hasGoogle ? 'available' : 'unavailable' } };
    },
    'match:list': async ({ before }) => ({ ok: true, page: await records.listMatches(player.playerId, before) }),
    'match:get': async ({ id }) => {
      const match = await records.getMatch(id, player.playerId);
      return match ? { ok: true, match } : failure('match-not-found');
    },
  } satisfies Partial<Handlers>;
}

function register<Name extends ClientMessageName>(
  socket: GameSocket, limits: Limits, name: Name, handler: Handler<Name>,
): void {
  const respond = async (payload: unknown): Promise<Answer<Name>> => {
    if (!limits.messages.take(socket.id) || !limits.traffic.take(socket.data.address)) {
      return failure('too-many-requests');
    }
    const parsed = clientMessages[name].safeParse(payload);
    if (!parsed.success) return failure('bad-request');
    try {
      return await handler(parsed.data as ClientPayload<Name>);
    } catch (error) {
      console.error(`Failed to handle ${name}`, error);
      return failure('server-error');
    }
  };
  // Clients can send anything, so the arguments are not what the types promise.
  (socket as Socket).on(name as string, async (payload: unknown, reply: unknown) => {
    const answer = await respond(payload);
    if (typeof reply === 'function') reply(answer);
  });
}

export function handleConnection(services: Services, socket: GameSocket): void {
  const { io, rooms, matchmaker, limits, watcherCounts } = services;
  const { player, token, codes, watching } = socket.data;
  const handlers: Handlers = {
    ...createRoomHandlers(services, socket),
    ...createWatchHandlers(services, socket),
    ...createPlayerHandlers(services, socket),
  };
  for (const name of Object.keys(handlers) as ClientMessageName[]) {
    register(socket, limits, name, handlers[name] as Handler<typeof name>);
  }
  socket.on('disconnect', () => {
    for (const code of codes) {
      if (!isWatched(io, roomChannel(code, player.playerId))) rooms.disconnected(player.playerId, code);
    }
    if (!isWatched(io, queueChannel(player.playerId))) matchmaker.remove(player.playerId);
    watching.forEach((code) => watcherCounts.changed(code));
  });
  socket.emit('session', { token, name: player.name });
}
