import { parseFen, type Game, type Piece } from '@xiangqi/rules';

export interface TrackedPiece {
  /** Stable for the whole game, so a moving piece can be animated. */
  readonly id: number;
  readonly piece: Piece;
  readonly square: number;
}

export function trackPieces(game: Pick<Game, 'initialFen' | 'history'>): TrackedPiece[] {
  const initial = parseFen(game.initialFen).board.flatMap((piece, square) =>
    piece ? [{ id: square, piece, square }] : [],
  );
  return game.history.reduce<TrackedPiece[]>(
    (pieces, { move }) =>
      pieces
        .filter((tracked) => tracked.square !== move.to)
        .map((tracked) => (tracked.square === move.from ? { ...tracked, square: move.to } : tracked)),
    initial,
  );
}
