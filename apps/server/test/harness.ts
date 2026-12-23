import { fileURLToPath } from 'node:url';
import type { ClientToServerEvents, RoomSnapshot, ServerToClientEvents } from '@xiangqi/protocol';
import { io, type Socket } from 'socket.io-client';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDatabase } from '../src/db/pglite.ts';
import { createRecords } from '../src/records.ts';
import { createMemoryStore } from '../src/roomStore.ts';
import { startServer, type ServerOptions } from '../src/server.ts';

export type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

const webRoot = fileURLToPath(new URL('./fixtures/web', import.meta.url));

/** A complete server with an in-process database, and clients that are cleaned up with it. */
export async function startHarness(options: Partial<ServerOptions> = {}) {
  const db = await createPgliteDatabase();
  await migrate(db);
  const records = createRecords(db);
  const server = await startServer({
    port: 0, sessionSecret: 'x'.repeat(32), store: createMemoryStore(), records, google: null,
    webRoot, trustedProxies: 0, ...options,
  });
  const url = `http://localhost:${server.port}`;
  const clients: Client[] = [];

  return {
    url,
    clients,
    server,
    records,
    /** How many matches are marked for review. */
    async flagged(): Promise<number> {
      return (await db.query('select 1 from matches where red_flagged or black_flagged')).length;
    },
    async connect(token?: string): Promise<{ client: Client; token: string }> {
      const client: Client = io(url, { transports: ['websocket'], auth: { token }, reconnection: false, forceNew: true });
      clients.push(client);
      const session = await new Promise<{ token: string }>((resolve) => client.once('session', resolve));
      return { client, token: session.token };
    },
    async close() {
      clients.forEach((client) => client.close());
      await server.close();
      await db.close();
    },
  };
}

export type Harness = Awaited<ReturnType<typeof startHarness>>;

export const stateWhere = (client: Client, accept: (room: RoomSnapshot) => boolean) =>
  new Promise<RoomSnapshot>((resolve) => {
    const listen = (room: RoomSnapshot) => {
      if (!accept(room)) return;
      client.off('room:state', listen);
      resolve(room);
    };
    client.on('room:state', listen);
  });
