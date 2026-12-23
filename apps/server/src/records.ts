import { randomUUID } from 'node:crypto';
import {
  MAX_RATED_GAMES_PER_PAIR, MIN_RATED_PLIES,
  type MatchDetail, type MatchPage, type MatchResult, type MatchSummary, type ProfileView, type Variant,
} from '@xiangqi/protocol';
import type { Side } from '@xiangqi/rules';
import type { Database, Queryable, Row } from './db/database.ts';
import { isMachineLike } from './fairPlay.ts';
import type { Player } from './match.ts';
import { INITIAL_RATING, ratingChanges, type RatingChange } from './rating.ts';

const PAGE_SIZE = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface FinishedMatch {
  readonly id: string;
  /** Xiangqi where it is missing, as in matches set aside by an older server. */
  readonly variant?: Variant;
  readonly ranked: boolean;
  readonly red: Player;
  readonly black: Player;
  readonly result: MatchResult;
  readonly moves: readonly string[];
  /** Milliseconds spent on each of the moves. */
  readonly thinkTimes: readonly number[];
  readonly startedAt: number;
  readonly endedAt: number;
}

interface PlayerRow extends Row {
  id: string;
  name: string;
  google_sub: string | null;
  rating: number;
  wins: number;
  losses: number;
  draws: number;
}

interface MatchRow extends Row {
  seq: string | number;
  id: string;
  variant: Variant;
  ranked: boolean;
  red_id: string;
  black_id: string;
  red_name: string;
  black_name: string;
  red_rating: number;
  black_rating: number;
  red_change: number | null;
  black_change: number | null;
  winner: Side | null;
  reason: MatchResult['reason'];
  moves: string[];
  ended_at: Date;
}

async function insertPlayer(db: Queryable, { playerId, name }: Player): Promise<void> {
  await db.query('insert into players (id, name) values ($1, $2) on conflict (id) do nothing', [playerId, name]);
}

/** Locks both players, always in the same order so that two matches cannot block each other. */
async function lockPlayers(tx: Queryable, red: Player, black: Player): Promise<Record<Side, PlayerRow>> {
  const ordered = [red, black].sort((a, b) => (a.playerId < b.playerId ? -1 : 1));
  for (const player of ordered) await insertPlayer(tx, player);
  const rows = await tx.query<PlayerRow>(
    'select * from players where id in ($1, $2) order by id for update',
    ordered.map((player) => player.playerId),
  );
  const find = ({ playerId }: Player): PlayerRow => {
    const row = rows.find((candidate) => candidate.id === playerId);
    if (!row) throw new Error(`Player ${playerId} is missing`);
    return row;
  };
  return { red: find(red), black: find(black) };
}

const changeOf = (row: Pick<MatchRow, 'red_change' | 'black_change'>): RatingChange | null =>
  row.red_change === null || row.black_change === null ? null : { red: row.red_change, black: row.black_change };

const gamesOf = (row: PlayerRow): number => row.wins + row.losses + row.draws;

async function applyRating(tx: Queryable, row: PlayerRow, side: Side, points: number, winner: Side | null) {
  const column = winner === null ? 'draws' : winner === side ? 'wins' : 'losses';
  await tx.query(`update players set rating = rating + $2, ${column} = ${column} + 1 where id = $1`, [row.id, points]);
}

/** Keeps throwaway guests from feeding rating points to one player. Needs both players locked. */
async function countsTowardsRating(tx: Queryable, match: FinishedMatch): Promise<boolean> {
  if (!match.ranked || match.moves.length < MIN_RATED_PLIES) return false;
  // Nobody is to blame when both players dropped out together.
  if (match.result.winner === null && match.result.reason === 'abandoned') return false;
  const [row] = await tx.query<{ games: string | number }>(
    `select count(*) as games from matches
     where red_change is not null and ended_at > $3
       and ((red_id = $1 and black_id = $2) or (red_id = $2 and black_id = $1))`,
    [match.red.playerId, match.black.playerId, new Date(match.endedAt - DAY_MS)],
  );
  return Number(row?.games) < MAX_RATED_GAMES_PER_PAIR;
}

const timesOf = (match: FinishedMatch, side: Side): number[] =>
  match.thinkTimes.filter((_, ply) => (ply % 2 === 0) === (side === 'red'));

async function record(tx: Queryable, match: FinishedMatch): Promise<RatingChange | null> {
  const { red, black, result } = match;
  const rows = await lockPlayers(tx, red, black);
  const change = (await countsTowardsRating(tx, match))
    ? ratingChanges(
        { rating: rows.red.rating, games: gamesOf(rows.red) },
        { rating: rows.black.rating, games: gamesOf(rows.black) },
        result.winner,
      )
    : null;
  const variant = match.variant ?? 'xiangqi';
  // The review compares moves with the xiangqi engine, which knows nothing of dark chess.
  const isSuspicious = (side: Side) => variant === 'xiangqi' && isMachineLike(timesOf(match, side));
  const [inserted] = await tx.query(
    `insert into matches (id, ranked, red_id, black_id, red_name, black_name, red_rating, black_rating,
       red_change, black_change, winner, reason, moves, started_at, ended_at,
       think_ms, red_flagged, black_flagged, variant)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
     on conflict (id) do nothing returning id`,
    [
      match.id, match.ranked, red.playerId, black.playerId, red.name, black.name, rows.red.rating, rows.black.rating,
      change?.red ?? null, change?.black ?? null, result.winner, result.reason, match.moves,
      new Date(match.startedAt), new Date(match.endedAt),
      match.thinkTimes.map(Math.round), isSuspicious('red'), isSuspicious('black'), variant,
    ],
  );
  if (!inserted) {
    const [known] = await tx.query<MatchRow>('select red_change, black_change from matches where id = $1', [match.id]);
    return known ? changeOf(known) : null;
  }
  if (change) {
    await applyRating(tx, rows.red, 'red', change.red, result.winner);
    await applyRating(tx, rows.black, 'black', change.black, result.winner);
  }
  return change;
}

function toSummary(row: MatchRow, readerId: string): MatchSummary {
  return {
    id: row.id,
    variant: row.variant,
    ranked: row.ranked,
    you: row.red_id === readerId ? 'red' : row.black_id === readerId ? 'black' : null,
    red: { name: row.red_name, rating: row.red_rating, change: row.red_change },
    black: { name: row.black_name, rating: row.black_rating, change: row.black_change },
    result: { winner: row.winner, reason: row.reason },
    plies: row.moves.length,
    endedAt: row.ended_at.getTime(),
  };
}

async function signIn(tx: Queryable, current: Player, sub: string): Promise<Player> {
  // One sign-in at a time per Google account, or two could create a player each.
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [sub]);
  const [known] = await tx.query<PlayerRow>('select id, name from players where google_sub = $1', [sub]);
  if (known) return { playerId: known.id, name: known.name };

  await insertPlayer(tx, current);
  const [linked] = await tx.query(
    'update players set google_sub = $2 where id = $1 and google_sub is null returning id',
    [current.playerId, sub],
  );
  if (linked) return current;
  const created = { playerId: randomUUID(), name: current.name };
  await tx.query('insert into players (id, name, google_sub) values ($1, $2, $3)', [created.playerId, created.name, sub]);
  return created;
}

export interface Records {
  /** Saves a match once and returns the rating changes; repeating it is harmless. */
  recordMatch(match: FinishedMatch): Promise<RatingChange | null>;
  profile(player: Player): Promise<Omit<ProfileView, 'google'>>;
  isLinked(playerId: string): Promise<boolean>;
  listMatches(playerId: string, before: number | null): Promise<MatchPage>;
  getMatch(id: string, readerId: string): Promise<MatchDetail | null>;
  /** The player behind a Google account; a new account is linked to the current guest. */
  signInWithGoogle(current: Player, sub: string): Promise<Player>;
}

export function createRecords(db: Database): Records {
  return {
    recordMatch: (match) => db.transaction((tx) => record(tx, match)),

    async profile({ playerId, name }) {
      const [row] = await db.query<PlayerRow>('select * from players where id = $1', [playerId]);
      if (!row) return { name, rating: INITIAL_RATING, wins: 0, losses: 0, draws: 0 };
      return { name: row.name, rating: row.rating, wins: row.wins, losses: row.losses, draws: row.draws };
    },

    async isLinked(playerId) {
      const [row] = await db.query<PlayerRow>('select google_sub from players where id = $1', [playerId]);
      return row?.google_sub != null;
    },

    async listMatches(playerId, before) {
      const rows = await db.query<MatchRow>(
        `select * from matches
         where (red_id = $1 or black_id = $1) and ($2::bigint is null or seq < $2::bigint)
         order by seq desc limit $3`,
        [playerId, before, PAGE_SIZE + 1],
      );
      const page = rows.slice(0, PAGE_SIZE);
      const last = page.at(-1);
      return {
        matches: page.map((row) => toSummary(row, playerId)),
        next: rows.length > PAGE_SIZE && last ? Number(last.seq) : null,
      };
    },

    async getMatch(id, readerId) {
      const [row] = await db.query<MatchRow>('select * from matches where id = $1', [id]);
      return row ? { ...toSummary(row, readerId), moves: row.moves } : null;
    },

    signInWithGoogle: (current, sub) => db.transaction((tx) => signIn(tx, current, sub)),
  };
}
