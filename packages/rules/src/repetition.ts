import type { HistoryEntry } from './game.ts';
import { opponentOf, type Side } from './types.ts';

export type RepetitionVerdict =
  | { readonly winner: Side; readonly reason: 'perpetual-check' | 'perpetual-chase' }
  | { readonly winner: null; readonly reason: 'repetition' };

/** Whether one and the same enemy piece is chased by every move the side makes in the cycle. */
function chasesOnePiece(cycle: readonly HistoryEntry[], side: Side): boolean {
  // Candidates are tracked by square; the victim's own moves carry its square along.
  const survivors = cycle.reduce<readonly number[] | null>((candidates, { side: mover, move, chased }) => {
    if (mover === side) return candidates ? candidates.filter((square) => chased.includes(square)) : chased;
    return candidates && candidates.map((square) => (square === move.from ? move.to : square));
  }, null);
  return survivors !== null && survivors.length > 0;
}

const checksThroughout = (cycle: readonly HistoryEntry[], side: Side): boolean =>
  cycle.filter((entry) => entry.side === side).every((entry) => entry.check);

function soleOffender(offends: (side: Side) => boolean): Side | null {
  const red = offends('red');
  return red === offends('black') ? null : red ? 'red' : 'black';
}

/** Judges the moves played between the first and the latest occurrence of a position. */
export function judgeRepetition(cycle: readonly HistoryEntry[]): RepetitionVerdict {
  const checker = soleOffender((side) => checksThroughout(cycle, side));
  if (checker) return { winner: opponentOf(checker), reason: 'perpetual-check' };

  const chaser = soleOffender((side) => chasesOnePiece(cycle, side));
  if (chaser) return { winner: opponentOf(chaser), reason: 'perpetual-chase' };

  return { winner: null, reason: 'repetition' };
}
