import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server } from 'socket.io';
import { clientAddress } from './address.ts';
import { createGoogleLogin, type GoogleOptions } from './googleLogin.ts';
import {
  announceWatchers, handleConnection, publishRoom, queueChannel, roomChannel, watchChannel, type GameServer, type Limits,
} from './handlers.ts';
import { createHttpHandler } from './http.ts';
import type { Player, Room } from './match.ts';
import { Matchmaker } from './matchmaker.ts';
import { RateLimiter } from './rateLimiter.ts';
import type { Records } from './records.ts';
import { RoomService } from './roomService.ts';
import type { RoomStore } from './roomStore.ts';
import { WatcherCounts } from './watcherCounts.ts';
import { createSessions } from './sessions.ts';

const HEARTBEAT_MS = 5_000;
const MAX_MESSAGE_BYTES = 4_096;
const SWEEP_MS = 60_000;
/** Generous, since a school or a mobile network can share one address. */
const MAX_CONNECTIONS_PER_ADDRESS = 50;

export interface ServerOptions {
  readonly port: number;
  readonly sessionSecret: string;
  readonly store: RoomStore;
  readonly records: Records;
  /** Null hides signing in with Google. */
  readonly google: GoogleOptions | null;
  readonly webRoot: string | undefined;
  readonly trustedProxies: number;
}

export interface RunningServer {
  readonly port: number;
  /** Saves everything and sends the players away, while the health check keeps passing. */
  retire(): Promise<void>;
  close(): Promise<void>;
}

/** Sends every change of a room to the players in it. */
function createPublisher(io: GameServer): (code: string, room: Room | null) => void {
  // A closed room no longer lists its players, so remember who to tell.
  const members = new Map<string, string[]>();
  return (code, room) => {
    if (!room) {
      for (const id of members.get(code) ?? []) io.to(roomChannel(code, id)).emit('room:closed', { code });
      io.to(watchChannel(code)).emit('room:closed', { code });
      members.delete(code);
      return;
    }
    members.set(code, Object.values(room.seats).flatMap((seat) => (seat ? [seat.playerId] : [])));
    publishRoom(io, room);
  };
}

function createMatchmaker(io: GameServer, rooms: RoomService): Matchmaker {
  return new Matchmaker((first, second) => {
    const code = rooms.createRanked(first, second);
    for (const { player } of [first, second]) {
      const channel = queueChannel(player.playerId);
      io.to(channel).emit('queue:matched', { code });
      io.in(channel).socketsLeave(channel);
    }
  });
}

/** Admits a connection only while its address has few enough of them. */
function limitConnections(io: GameServer): void {
  const connections = new Map<string, number>();
  io.use((socket, next) => {
    const isFull = (connections.get(socket.data.address) ?? 0) >= MAX_CONNECTIONS_PER_ADDRESS;
    next(isFull ? new Error('too-many-connections') : undefined);
  });
  io.on('connection', (socket) => {
    const { address } = socket.data;
    connections.set(address, (connections.get(address) ?? 0) + 1);
    socket.on('disconnect', () => {
      const left = (connections.get(address) ?? 1) - 1;
      if (left > 0) connections.set(address, left);
      else connections.delete(address);
    });
  });
}

export async function startServer(options: ServerOptions): Promise<RunningServer> {
  const { records, trustedProxies } = options;
  const sessions = createSessions(options.sessionSecret);
  const googleLogin = options.google && createGoogleLogin({
    google: options.google,
    sessions,
    records,
    addressOf: (request) => clientAddress(request.headers, request.socket.remoteAddress, trustedProxies),
  });
  const http = createServer(createHttpHandler(options.webRoot, googleLogin));
  const io: GameServer = new Server(http, {
    pingInterval: HEARTBEAT_MS,
    pingTimeout: HEARTBEAT_MS,
    maxHttpBufferSize: MAX_MESSAGE_BYTES,
    serveClient: false,
  });

  const rooms = new RoomService({ store: options.store, record: records.recordMatch, publish: createPublisher(io) });
  await rooms.restoreAll();
  const matchmaker = createMatchmaker(io, rooms);
  const limits: Limits = {
    messages: new RateLimiter({ burst: 30, perSecond: 5 }),
    traffic: new RateLimiter({ burst: 300, perSecond: 60 }),
    phrases: new RateLimiter({ burst: 3, perSecond: 0.3 }),
    crowd: new RateLimiter({ burst: 12, perSecond: 2 }),
    rooms: new RateLimiter({ burst: 30, perSecond: 0.5 }),
  };
  const watcherCounts = new WatcherCounts((code) => {
    const room = rooms.find(code);
    if (room) announceWatchers(io, room);
  });
  const sweeper = setInterval(() => {
    Object.values(limits).forEach((limiter: RateLimiter) => limiter.sweep());
    googleLogin?.sweep();
  }, SWEEP_MS);

  io.use((socket, next) => {
    const { auth, headers, address } = socket.handshake;
    const known: Player | null = sessions.verify(auth.token);
    const session = known ? { token: String(auth.token), player: known } : sessions.issue();
    socket.data = { ...session, address: clientAddress(headers, address, trustedProxies), codes: new Set(), watching: new Set(), queueIntent: 0 };
    next();
  });
  limitConnections(io);
  io.on('connection', (socket) =>
    handleConnection({ io, rooms, matchmaker, records, limits, watcherCounts, hasGoogle: googleLogin !== null }, socket),
  );

  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(options.port, resolve);
  });

  let retiring: Promise<void> | null = null;
  const putAway = async () => {
    matchmaker.close();
    watcherCounts.close();
    // From here on rooms are neither judged nor changed, so nobody dropped below is marked as gone.
    const saved = rooms.close();
    io.disconnectSockets(true);
    await saved;
  };
  const retire = (): Promise<void> => (retiring ??= putAway());
  io.use((_socket, next) => next(retiring ? new Error('retired') : undefined));

  return {
    port: (http.address() as AddressInfo).port,
    retire,
    async close() {
      clearInterval(sweeper);
      await retire();
      await io.close();
    },
  };
}
