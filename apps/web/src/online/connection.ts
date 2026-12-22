import type {
  ClientMessageName, ClientPayload, ClientToServerEvents, ErrorCode, Reply, ReplyData, RoomSnapshot,
  ServerToClientEvents,
} from '@xiangqi/protocol';
import { io, type Socket } from 'socket.io-client';
import { storage } from '../storage.ts';

const REPLY_TIMEOUT_MS = 5_000;
const TOKEN_KEY = 'xiangqi-session';

export type RequestError = ErrorCode | 'timeout';
export type RequestReply<Name extends ClientMessageName> =
  | Extract<Reply<ReplyData[Name]>, { ok: true }>
  | { readonly ok: false; readonly error: RequestError };

export interface ConnectionListener {
  /** Also called on subscribing while connected. */
  onConnect(): void;
  onDisconnect(): void;
  onState(room: RoomSnapshot): void;
  onClosed(code: string): void;
}

export interface Connection {
  request<Name extends ClientMessageName>(name: Name, payload: ClientPayload<Name>): Promise<RequestReply<Name>>;
  subscribe(listener: ConnectionListener): () => void;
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
    token = session.token;
    storage.write(TOKEN_KEY, token);
  });

  return {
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
      const onConnect = () => listener.onConnect();
      const onDisconnect = () => listener.onDisconnect();
      const onState = (room: RoomSnapshot) => listener.onState(room);
      const onClosed = ({ code }: { code: string }) => listener.onClosed(code);
      socket.on('connect', onConnect);
      socket.on('disconnect', onDisconnect);
      socket.on('room:state', onState);
      socket.on('room:closed', onClosed);
      if (socket.connected) onConnect();
      else socket.connect();
      return () => {
        socket.off('connect', onConnect);
        socket.off('disconnect', onDisconnect);
        socket.off('room:state', onState);
        socket.off('room:closed', onClosed);
      };
    },
  };
}
