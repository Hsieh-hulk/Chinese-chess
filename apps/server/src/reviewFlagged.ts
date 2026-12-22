import { chooseMove } from '@xiangqi/ai';
import type { Game } from '@xiangqi/rules';
import { loadConfig } from './config.ts';
import { createPgDatabase, type Row } from './db/database.ts';
import { engineAgreement } from './engineAgreement.ts';

const LIMIT = 20;
const ENGINE_MS = 500;

const ask = (game: Game) => chooseMove(game, 'hard', { timeMs: ENGINE_MS });

interface FlaggedRow extends Row {
  id: string;
  red_name: string;
  black_name: string;
  red_flagged: boolean;
  black_flagged: boolean;
  moves: string[];
}

/** Prints the latest games marked for their thinking times, with how often the engine agrees. */
const { databaseUrl, databaseCa } = loadConfig({ ...process.env, NODE_ENV: undefined });
if (!databaseUrl) throw new Error('DATABASE_URL is required');
const db = createPgDatabase({ url: databaseUrl, ca: databaseCa });
const rows = await db.query<FlaggedRow>(
  'select id, red_name, black_name, red_flagged, black_flagged, moves from matches where red_flagged or black_flagged order by seq desc limit $1',
  [LIMIT],
);
for (const row of rows) {
  for (const side of ['red', 'black'] as const) {
    if (!row[`${side}_flagged`]) continue;
    const agreement = Math.round(engineAgreement(row.moves, side, ask) * 100);
    console.log(`/match/${row.id}  ${side.padEnd(5)}  ${row[`${side}_name`]}  engine agreement ${agreement}%`);
  }
}
if (rows.length === 0) console.log('No games are marked for review.');
await db.close();
