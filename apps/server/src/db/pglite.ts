import { PGlite } from '@electric-sql/pglite';
import type { Database, Row } from './database.ts';

/** PostgreSQL inside this process, for development and tests. Kept in memory unless a folder is given. */
export async function createPgliteDatabase(folder?: string): Promise<Database> {
  const db = await PGlite.create(folder);
  return {
    query: async <T extends Row>(sql: string, params: readonly unknown[] = []) =>
      (await db.query<T>(sql, [...params])).rows,
    transaction: (work) =>
      db.transaction((tx) =>
        work({
          query: async <T extends Row>(sql: string, params: readonly unknown[] = []) =>
            (await tx.query<T>(sql, [...params])).rows,
        }),
      ),
    close: () => db.close(),
  };
}
