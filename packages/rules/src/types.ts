export type Side = 'red' | 'black';

export type PieceType = 'king' | 'advisor' | 'elephant' | 'horse' | 'rook' | 'cannon' | 'pawn';

export interface Piece {
  readonly side: Side;
  readonly type: PieceType;
}

/** 90 squares, indexed by `rank * 9 + file`. Red's home rank is 0. */
export type Board = readonly (Piece | null)[];

export interface Position {
  readonly board: Board;
  readonly turn: Side;
  /** Plies since the last capture. */
  readonly halfmoveClock: number;
  readonly fullmoveNumber: number;
}

export interface Move {
  readonly from: number;
  readonly to: number;
}

export const opponentOf = (side: Side): Side => (side === 'red' ? 'black' : 'red');
