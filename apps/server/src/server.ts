import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type {
  ClientMessageName, ClientPayload, ClientToServerEvents, ErrorCode, Reply, ReplyData, ServerToClientEvents,
} from '@xiangqi/protocol';
import { clientMessages } from '@xiangqi/protocol/validation';
import { Server, type DefaultEventsMap, type Socket } from 'socket.io';
import { createHttpHandler } from './http.ts';
import { sideOf, snapshotFor, type Player, type Room, type Transition } from './match.ts';
import { RateLimiter } from './rateLimiter.ts';
import { RoomService } from './roomService.ts';
import type { RoomStore } from './roomStore.ts';
import { createSessions } from './sessions.ts';

const HEARTBEAT_MS = 5_000;
const MAX_MESSAGE_BYTES = 4_096;
const SWEEP_MS = 60_000;
/** Generous, since a school or a mobile network can share one address. */
const MAX_CONNECTIONS_PER_ADDRESS = 50;

interface SocketData {
  player: Player;
  token: string;
  address: string;
  /** Rooms this connection is watching. */
  codes: Set<string>;
}

type GameServer = Server<ClientToServerEvents, ServerToClientEvents, DefaultEventsMap, SocketData>;
type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, DefaultEventsMap, SocketData>;

export interface ServerOptions {
  readonly port: number;
  readonly sessionSecret: string;
  readonly store: RoomStore;
  readonly webRoot: string | undefined;
  readonly trustedProxies: number;
}

export interface RunningServer {
  readonly port: number;
  close(): Promise<void>;
}

const channelOf = (code: string, playerId: string): string => `${code}:${playerId}`;

/** The address seen by the outermost proxy we trust; entries before it could be forged. */
function clientAddress(socket: GameSocket, trustedProxies: number): string {
  const forwarded = String(socket.handshake.headers['x-forwarded-for'] ?? '').split(',').map((part) => part.trim());
  return (trustedProxies > 0 && forwarded.at(-trustedProxies)) || socket.handshake.address;
}

type Handler<Name extends ClientMessageName> = (payload: ClientPayload<Name>) => Reply<ReplyData[Name]>;
type Handlers = { readonly [Name in ClientMessageName]: Handler<Name> };

const acknowledge = (transition: Transition): Reply => (transition.ok ? { ok: true } : transition);

function createHandlers(io: GameServer, service: RoomService, limits: Limits, socket: GameSocket): Handlers {
  const { player, codes, address } = socket.data;

  const watch = (code: string) => {
    codes.add(code);
    void socket.join(channelOf(code, player.playerId));
    service.connected(player.playerId, code);
  };

  return {
    'room:create': (options) => {
      if (!limits.rooms.take(address)) return { ok: false, error: 'too-many-requests' };
      const created = service.create(player, options);
      if (created.ok) watch(created.code);
      return created;
    },
    'room:join': ({ code }) => {
      const isReturning = service.isSeated(player, code);
      if (!isReturning && limits.rooms.isExhausted(address)) return { ok: false, error: 'too-many-requests' };
      const joined = service.join(player, code);
      if (!joined.ok) {
        // Identities are free, so guesses are counted per address. Returning players are not.
        limits.rooms.take(address);
        return joined;
      }
      watch(code);
      // Read the room again: watching it has just marked this player as present.
      const room = service.find(code);
      const side = room && sideOf(room, player.playerId);
      return side ? { ok: true, room: snapshotFor(room, side, Date.now()) } : { ok: false, error: 'room-not-found' };
    },
    'room:leave': ({ code }) => {
      codes.delete(code);
      void socket.leave(channelOf(code, player.playerId));
      if (!isWatched(io, code, player.playerId)) service.leave(player, code);
      return { ok: true };
    },
    'game:move': ({ code, ...move }) => acknowledge(service.act(player, code, { type: 'move', ...move })),
    'game:resign': ({ code }) => acknowledge(service.act(player, code, { type: 'resign' })),
    'game:offer': ({ code, kind }) => acknowledge(service.act(player, code, { type: 'offer', kind })),
    'game:answer': ({ code, ...answer }) => acknowledge(service.act(player, code, { type: 'answer', ...answer })),
  };
}

const isWatched = (io: GameServer, code: string, playerId: string): boolean =>
  (io.sockets.adapter.rooms.get(channelOf(code, playerId))?.size ?? 0) > 0;

interface Limits {
  /** Per connection, for everything. */
  readonly messages: RateLimiter;
  /** Per address, for everything, so that opening more connections does not help. */
  readonly traffic: RateLimiter;
  /** Per address, for creating rooms and trying codes that do not work. */
  readonly rooms: RateLimiter;
}

function register<Name extends ClientMessageName>(
  socket: GameSocket, limits: Limits, name: Name, handler: Handler<Name>,
): void {
  const respond = (payload: unknown): Reply<ReplyData[Name]> => {
    const failure = (error: ErrorCode) => ({ ok: false, error }) as const;
    if (!limits.messages.take(socket.id) || !limits.traffic.take(socket.data.address)) return failure('too-many-requests');
    const parsed = clientMessages[name].safeParse(payload);
    if (!parsed.success) return failure('bad-request');
    try {
      return handler(parsed.data as ClientPayload<Name>);
    } catch (error) {
      console.error(`Failed to handle ${name}`, error);
      return failure('server-error');
    }
  };
  // Clients can send anything, so the arguments are not what the types promise.
  (socket as Socket).on(name as string, (payload: unknown, reply: unknown) => {
    const answer = respond(payload);
    if (typeof reply === 'function') reply(answer);
  });
}

function handleConnection(io: GameServer, service: RoomService, limits: Limits, socket: GameSocket): void {
  const { player, token, codes } = socket.data;
  const handlers = createHandlers(io, service, limits, socket);
  for (const name of Object.keys(handlers) as ClientMessageName[]) {
    register(socket, limits, name, handlers[name] as Handler<typeof name>);
  }
  socket.on('disconnect', () => {
    for (const code of codes) {
      if (!isWatched(io, code, player.playerId)) service.disconnected(player.playerId, code);
    }
  });
  socket.emit('session', { token, name: player.name });
}

function publishTo(io: GameServer, code: string, room: Room | null, members: Map<string, string[]>): void {
  // A closed room no longer lists its players, so remember who to tell.
  const playerIds = room
    ? Object.values(room.seats).flatMap((seat) => (seat ? [seat.playerId] : []))
    : (members.get(code) ?? []);
  if (!room) {
    members.delete(code);
    for (const id of playerIds) io.to(channelOf(code, id)).emit('room:closed', { code });
    return;
  }
  members.set(code, playerIds);
  const now = Date.now();
  for (const id of playerIds) {
    const side = sideOf(room, id);
    if (side) io.to(channelOf(code, id)).emit('room:state', snapshotFor(room, side, now));
  }
}

export async function startServer(options: ServerOptions): Promise<RunningServer> {
  const http = createServer(createHttpHandler(options.webRoot));
  const io: GameServer = new Server(http, {
    pingInterval: HEARTBEAT_MS,
    pingTimeout: HEARTBEAT_MS,
    maxHttpBufferSize: MAX_MESSAGE_BYTES,
    serveClient: false,
  });
  const members = new Map<string, string[]>();
  const service = new RoomService({
    store: options.store,
    publish: (code, room) => publishTo(io, code, room, members),
  });
  await service.restoreAll();

  const sessions = createSessions(options.sessionSecret);
  const limits: Limits = {
    messages: new RateLimiter({ burst: 30, perSecond: 5 }),
    traffic: new RateLimiter({ burst: 300, perSecond: 60 }),
    rooms: new RateLimiter({ burst: 30, perSecond: 0.5 }),
  };
  const sweeper = setInterval(() => {
    Object.values(limits).forEach((limiter: RateLimiter) => limiter.sweep());
  }, SWEEP_MS);

  const connections = new Map<string, number>();
  io.use((socket, next) => {
    const address = clientAddress(socket, options.trustedProxies);
    if ((connections.get(address) ?? 0) >= MAX_CONNECTIONS_PER_ADDRESS) return next(new Error('too-many-connections'));
    const token: unknown = socket.handshake.auth.token;
    const player = sessions.verify(token);
    const session = player ? { token: String(token), player } : sessions.issue();
    socket.data = { ...session, address, codes: new Set() };
    next();
  });
  io.on('connection', (socket) => {
    const { address } = socket.data;
    connections.set(address, (connections.get(address) ?? 0) + 1);
    socket.on('disconnect', () => {
      const left = (connections.get(address) ?? 1) - 1;
      if (left > 0) connections.set(address, left);
      else connections.delete(address);
    });
    handleConnection(io, service, limits, socket);
  });

  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(options.port, resolve);
  });

  return {
    port: (http.address() as AddressInfo).port,
    async close() {
      clearInterval(sweeper);
      // First stop judging rooms, so that players dropped by the shutdown are not marked as gone.
      await service.close();
      await io.close();
    },
  };
}
