import pg from 'pg';

export type Row = Record<string, unknown>;

export interface Queryable {
  query<T extends Row>(sql: string, params?: readonly unknown[]): Promise<T[]>;
}

export interface Database extends Queryable {
  /** Runs `work` in one transaction: all of it takes effect, or none. */
  transaction<T>(work: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const MAX_CONNECTIONS = 10;
const CONNECT_TIMEOUT_MS = 10_000;
const QUERY_TIMEOUT_MS = 10_000;

const queryableFrom = (source: pg.Pool | pg.PoolClient): Queryable => ({
  query: async <T extends Row>(sql: string, params: readonly unknown[] = []) =>
    (await source.query<T>(sql, [...params])).rows,
});

/** Parameters with which a connection string could quietly weaken the encryption. */
const TLS_PARAMETERS = ['sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'sslnegotiation', 'uselibpqcompat', 'ssl'];

export interface PgOptions {
  readonly url: string;
  /** Certificate authority (PEM) of the database, where it is not a public one. */
  readonly ca: string | undefined;
}

/** Anything beyond this computer is encrypted, and the certificate checked. */
export function tlsFor(url: string, ca: string | undefined): false | { rejectUnauthorized: true; ca?: string } {
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);
  return isLocal ? false : { rejectUnauthorized: true, ...(ca && { ca }) };
}

export function createPgDatabase({ url, ca }: PgOptions): Database {
  const address = new URL(url);
  TLS_PARAMETERS.forEach((name) => address.searchParams.delete(name));
  const pool = new pg.Pool({
    connectionString: address.href,
    ssl: tlsFor(url, ca),
    max: MAX_CONNECTIONS,
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    // Measured here, since connection poolers may refuse the server-side setting.
    query_timeout: QUERY_TIMEOUT_MS,
  });
  // Idle connections may be cut at any time; the pool replaces them.
  pool.on('error', (error) => console.error('Lost an idle database connection', error));

  return {
    ...queryableFrom(pool),
    async transaction(work) {
      const client = await pool.connect();
      let broken: Error | undefined;
      // The pool stops listening once a connection is handed out, and an unheard error ends the process.
      const noteLoss = (error: Error) => (broken = error);
      client.on('error', noteLoss);
      try {
        await client.query('begin');
        const result = await work(queryableFrom(client));
        await client.query('commit');
        return result;
      } catch (error) {
        await client.query('rollback').catch((failure: Error) => (broken = failure));
        throw error;
      } finally {
        client.off('error', noteLoss);
        client.release(broken);
      }
    },
    close: () => pool.end(),
  };
}
