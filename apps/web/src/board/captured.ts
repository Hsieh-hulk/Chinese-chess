import type { Piece, PieceType } from '@xiangqi/rules';

export interface CapturedPieces {
  /** Black pieces captured by Red, sorted strongest-first. */
  readonly red: readonly Piece[];
  /** Red pieces captured by Black, sorted strongest-first. */
  readonly black: readonly Piece[];
}

const RANK_ORDER: Readonly<Record<PieceType, number>> = {
  king: 0,
  advisor: 1,
  elephant: 2,
  rook: 3,
  horse: 4,
  cannon: 5,
  pawn: 6,
};

const byRank = (a: Piece, b: Piece): number => RANK_ORDER[a.type] - RANK_ORDER[b.type];

/** Derives captured pieces for both sides from a game's history without mutating it. */
export function capturedPieces(history: readonly { readonly captured: Piece | null }[]): CapturedPieces {
  const red: Piece[] = [];
  const black: Piece[] = [];
  for (const entry of history) {
    if (!entry.captured) continue;
    if (entry.captured.side === 'black') red.push(entry.captured);
    else black.push(entry.captured);
  }
  return {
    red: red.toSorted(byRank),
    black: black.toSorted(byRank),
  };
}
