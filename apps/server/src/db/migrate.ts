import { readdir, readFile } from 'node:fs/promises';
import type { Database, Queryable } from './database.ts';

const FOLDER = new URL('../../migrations/', import.meta.url);
/** Any constant will do; it keeps two starting servers from migrating at once. */
const LOCK_ID = 7_315_001;

/** Splits on semicolons that end a line, which is how the migration files are written. */
const statementsOf = (sql: string): string[] => sql.split(/;\s*$/m).map((part) => part.trim()).filter(Boolean);

async function applyPending(tx: Queryable): Promise<void> {
  await tx.query('select pg_advisory_xact_lock($1)', [LOCK_ID]);
  await tx.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
  await tx.query('alter table schema_migrations enable row level security');
  const applied = new Set((await tx.query<{ name: string }>('select name from schema_migrations')).map((row) => row.name));
  const files = (await readdir(FOLDER)).filter((name) => name.endsWith('.sql')).sort();
  for (const name of files.filter((file) => !applied.has(file))) {
    for (const statement of statementsOf(await readFile(new URL(name, FOLDER), 'utf8'))) await tx.query(statement);
    await tx.query('insert into schema_migrations (name) values ($1)', [name]);
  }
}

/** Brings the schema up to date. Either every pending migration is applied, or none. */
export const migrate = (db: Database): Promise<void> => db.transaction(applyPending);
