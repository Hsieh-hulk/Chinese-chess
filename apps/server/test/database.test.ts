import { createServer, type Server } from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, test, vi } from 'vitest';
import { createPgDatabase, tlsFor } from '../src/db/database.ts';

let server: Server | undefined;
afterEach(() => void server?.close());

/** Accepts a login like PostgreSQL, then hangs up on the first statement. */
async function startFlakyPostgres(): Promise<string> {
  const message = (type: string, body: Buffer) => {
    const head = Buffer.alloc(5);
    head.write(type);
    head.writeInt32BE(body.length + 4, 1);
    return Buffer.concat([head, body]);
  };
  server = createServer((socket) => {
    socket.on('error', () => {});
    socket.once('data', () => {
      socket.write(Buffer.concat([message('R', Buffer.alloc(4)), message('Z', Buffer.from('I'))]));
      socket.once('data', () => socket.destroy());
    });
  });
  await new Promise<void>((resolve) => server!.listen(0, resolve));
  return `postgres://u:p@localhost:${(server.address() as AddressInfo).port}/db`;
}

test('a connection lost in the middle of a transaction is an error, not a crash', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const crash = vi.fn();
  process.on('uncaughtException', crash);
  const db = createPgDatabase({ url: await startFlakyPostgres(), ca: undefined });
  await expect(db.transaction(async () => 1)).rejects.toThrow();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(crash).not.toHaveBeenCalled();
  process.off('uncaughtException', crash);
  await db.close();
  log.mockRestore();
});

test('connections to another machine are always encrypted and verified', () => {
  expect(tlsFor('postgres://u:p@localhost/db', undefined)).toBe(false);
  expect(tlsFor('postgres://u:p@db.example.com/db', undefined)).toEqual({ rejectUnauthorized: true });
  expect(tlsFor('postgres://u:p@db.example.com/db?sslmode=disable', 'PEM')).toEqual({ rejectUnauthorized: true, ca: 'PEM' });
});
