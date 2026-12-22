/** Moves at the start that are often played from memory. */
const OPENING_MOVES = 10;
const MIN_MOVES = 20;
const MIN_MEAN_MS = 1_500;
const MAX_VARIATION = 0.2;

/**
 * Whether one player's thinking times are too even for a person. Someone relaying an engine's moves
 * takes about as long for an obvious recapture as for a hard decision. This only marks a game for
 * review; it is no proof.
 */
export function isMachineLike(thinkTimes: readonly number[]): boolean {
  const times = thinkTimes.slice(OPENING_MOVES);
  if (times.length < MIN_MOVES) return false;
  const mean = times.reduce((sum, time) => sum + time, 0) / times.length;
  if (mean < MIN_MEAN_MS) return false;
  const variance = times.reduce((sum, time) => sum + (time - mean) ** 2, 0) / times.length;
  return Math.sqrt(variance) / mean < MAX_VARIATION;
}
