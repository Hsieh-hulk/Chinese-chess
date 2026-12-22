import type {
  ClientMessageName, ClientPayload, ClientToServerEvents, ErrorCode, Reply, ReplyData, RoomSnapshot, Said,
  ServerToClientEvents, WatchSnapshot,
} from '@xiangqi/protocol';
import { io, type Socket } from 'socket.io-client';
import { rememberNoRoom } from './activeRoom.ts';
import { storage } from '../storage.ts';

const REPLY_TIMEOUT_MS = 5_000;
/** Pause before trying again after the server itself has turned the connection away. */
const REFUSED_RETRY_MS = 2_000;
const TOKEN_KEY = 'xiangqi-session';

export type RequestError = ErrorCode | 'timeout';
export type RequestReply<Name extends ClientMessageName> =
  | Extract<Reply<ReplyData[Name]>, { ok: true }>
  | { readonly ok: false; readonly error: RequestError };

export interface ConnectionListener {
  /** Also called on subscribing while connected. */
  onConnect?(): void;
  onDisconnect?(): void;
  onState?(room: RoomSnapshot): void;
  onClosed?(code: string): void;
  /** The current state of a game followed as a visitor. */
  onWatch?(room: WatchSnapshot): void;
  onSaid?(said: Said): void;
  onWatchers?(code: string, watchers: number): void;
  /** An opponent has been found and waits in this room. */
  onMatched?(code: string): void;
}

export interface Connection {
  request<Name extends ClientMessageName>(name: Name, payload: ClientPayload<Name>): Promise<RequestReply<Name>>;
  subscribe(listener: ConnectionListener): () => void;
  /** Address of Google's consent page, or null if it cannot be reached. */
  startGoogleLogin(): Promise<string | null>;
  /** After returning from Google: becomes the signed-in player. False if there is nothing to collect. */
  claimLogin(): Promise<boolean>;
  /** Forgets the player on this device and carries on as a new guest. */
  signOut(): void;
}

async function postJson(path: string, body: object): Promise<Record<string, unknown> | null> {
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return response.ok ? ((await response.json()) as Record<string, unknown>) : null;
  } catch (error) {
    console.warn(`No answer from ${path}`, error);
    return null;
  }
}

/** Connects on first use, so playing on one device needs no server. */
export function createConnection(): Connection {
  let token = storage.read(TOKEN_KEY);
  const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io({
    autoConnect: false,
    transports: ['websocket', 'polling'],
    // Fall back to polling where WebSockets are blocked.
    tryAllTransports: true,
    reconnectionDelay: 500,
    reconnectionDelayMax: 3_000,
    auth: (send) => send({ token }),
  });
  socket.on('session', (session) => {
    // Writing only what is new keeps this tab from undoing a change made in another.
    if (session.token === token) return;
    token = session.token;
    storage.write(TOKEN_KEY, token);
  });

  // Socket.IO gives up when refused, which happens briefly while the server is being updated.
  const retryWhenRefused = () => {
    if (!socket.active) setTimeout(() => socket.connect(), REFUSED_RETRY_MS);
  };
  socket.on('connect_error', retryWhenRefused);
  socket.on('disconnect', (reason) => {
    if (reason === 'io server disconnect') retryWhenRefused();
  });

  /** Connects again as another player; null asks the server for a new guest. */
  const switchPlayer = (next: string | null) => {
    token = next;
    storage.write(TOKEN_KEY, next);
    rememberNoRoom();
    socket.disconnect().connect();
  };
  // Another tab has signed in or out.
  window.addEventListener('storage', ({ key, newValue }) => {
    if (key !== TOKEN_KEY || !newValue || newValue === token) return;
    token = newValue;
    if (socket.active) socket.disconnect().connect();
  });

  return {
    async startGoogleLogin() {
      const url = (await postJson('/auth/google/start', { token }))?.url;
      return typeof url === 'string' ? url : null;
    },
    async claimLogin() {
      const claimed = (await postJson('/auth/claim', {}))?.token;
      if (typeof claimed !== 'string') return false;
      switchPlayer(claimed);
      return true;
    },
    signOut: () => switchPlayer(null),
    async request(name, payload) {
      socket.connect();
      try {
        // The event map ties each name to its payload and reply, which TypeScript cannot follow here.
        const untyped = socket.timeout(REPLY_TIMEOUT_MS) as unknown as Socket;
        return (await untyped.emitWithAck(name, payload)) as never;
      } catch {
        // Socket.IO rejects for one reason only: no answer in time.
        return { ok: false, error: 'timeout' };
      }
    },
    subscribe(listener) {
      const onConnect = () => listener.onConnect?.();
      const onDisconnect = () => listener.onDisconnect?.();
      const onState = (room: RoomSnapshot) => listener.onState?.(room);
      const onClosed = ({ code }: { code: string }) => listener.onClosed?.(code);
      const onMatched = ({ code }: { code: string }) => listener.onMatched?.(code);
      const onWatch = (room: WatchSnapshot) => listener.onWatch?.(room);
      const onSaid = (said: Said) => listener.onSaid?.(said);
      socket.on('watch:state', onWatch);
      const onCount = (count: { code: string; watchers: number }) => listener.onWatchers?.(count.code, count.watchers);
      socket.on('watch:count', onCount);
      socket.on('chat:said', onSaid);
      socket.on('queue:matched', onMatched);
      socket.on('connect', onConnect);
      socket.on('disconnect', onDisconnect);
      socket.on('room:state', onState);
      socket.on('room:closed', onClosed);
      if (socket.connected) onConnect();
      else socket.connect();
      return () => {
        socket.off('watch:state', onWatch);
        socket.off('watch:count', onCount);
        socket.off('chat:said', onSaid);
        socket.off('queue:matched', onMatched);
        socket.off('connect', onConnect);
        socket.off('disconnect', onDisconnect);
        socket.off('room:state', onState);
        socket.off('room:closed', onClosed);
      };
    },
  };
}
