import type { Piece, PieceType, Side } from './types.ts';

/** What lies on each of the 32 squares at the start. Whoever holds it must not show it to a player. */
export type DarkDeal = readonly Piece[];

const COUNTS: Readonly<Record<PieceType, number>> = {
  king: 1, advisor: 2, elephant: 2, rook: 2, horse: 2, cannon: 2, pawn: 5,
};
const LETTERS: Readonly<Record<PieceType, string>> = {
  king: 'k', advisor: 'a', elephant: 'b', horse: 'n', rook: 'r', cannon: 'c', pawn: 'p',
};
const SIDES: readonly Side[] = ['red', 'black'];
const TYPES = Object.keys(COUNTS) as PieceType[];

/** All 32 pieces of a game. */
export const DARK_SET: readonly Piece[] = SIDES.flatMap((side) =>
  TYPES.flatMap((type) => Array.from({ length: COUNTS[type] }, () => ({ side, type }))),
);

export const isSamePiece = (a: Piece, b: Piece): boolean => a.side === b.side && a.type === b.type;

/** As in FEN: capitals are red. */
export const pieceLetter = ({ side, type }: Piece): string =>
  side === 'red' ? LETTERS[type].toUpperCase() : LETTERS[type];

export const parsePieceLetter = (letter: string): Piece | null =>
  DARK_SET.find((piece) => pieceLetter(piece) === letter) ?? null;

/** Shuffles the set. `randomBelow(n)` returns a whole number from 0 up to n - 1. */
export function createDeal(randomBelow: (limit: number) => number): DarkDeal {
  const pieces = [...DARK_SET];
  for (let last = pieces.length - 1; last > 0; last--) {
    const other = randomBelow(last + 1);
    [pieces[last], pieces[other]] = [pieces[other]!, pieces[last]!];
  }
  return pieces;
}

export const formatDeal = (deal: DarkDeal): string => deal.map(pieceLetter).join('');

const sorted = (letters: string): string => [...letters].sort().join('');

/** Reads what `formatDeal` wrote; throws unless it is exactly the full set. */
export function parseDeal(text: string): DarkDeal {
  if (sorted(text) !== sorted(formatDeal(DARK_SET))) throw new Error('Invalid deal');
  return [...text].map((letter) => parsePieceLetter(letter)!);
}
