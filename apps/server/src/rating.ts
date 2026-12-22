import type { Side } from '@xiangqi/rules';

export const INITIAL_RATING = 1200;
const RATING_FLOOR = 100;
const NEWCOMER_GAMES = 30;
const K_NEWCOMER = 40;
const K_REGULAR = 20;

export interface Rated {
  readonly rating: number;
  /** Ranked games played so far. */
  readonly games: number;
}

export type RatingChange = Readonly<Record<Side, number>>;

function change(player: Rated, opponent: Rated, score: number): number {
  const expected = 1 / (1 + 10 ** ((opponent.rating - player.rating) / 400));
  const k = player.games < NEWCOMER_GAMES ? K_NEWCOMER : K_REGULAR;
  const points = Math.round(k * (score - expected));
  return Math.max(points, RATING_FLOOR - player.rating);
}

/** Elo rating changes for one game; a null winner is a draw. */
export function ratingChanges(red: Rated, black: Rated, winner: Side | null): RatingChange {
  const score = winner === null ? 0.5 : winner === 'red' ? 1 : 0;
  return { red: change(red, black, score), black: change(black, red, 1 - score) };
}
