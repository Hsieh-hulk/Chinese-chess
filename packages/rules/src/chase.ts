import { applyMove, isInCheck, isLegalMove, legalMoves } from './moves.ts';
import { hasCrossedRiver, rankOf } from './squares.ts';
import type { Move, Piece, PieceType, Position } from './types.ts';

/** Relative strength, used only to tell a winning capture from an exchange. */
const STRENGTH: Readonly<Record<PieceType, number>> = {
  pawn: 1, advisor: 2, elephant: 2, horse: 4, cannon: 4, rook: 9, king: 100,
};

/** Kings and pawns still on their own side may be attacked freely. */
function canBeChased(piece: Piece, square: number): boolean {
  if (piece.type === 'king') return false;
  return piece.type !== 'pawn' || hasCrossedRiver(rankOf(square), piece.side);
}

function isWinningCapture(position: Position, move: Move): boolean {
  const attacker = position.board[move.from];
  const target = position.board[move.to];
  // Kings and pawns are allowed to chase.
  if (!attacker || !target || attacker.type === 'king' || attacker.type === 'pawn') return false;
  if (!canBeChased(target, move.to)) return false;

  const targetToMove: Position = { ...position, turn: target.side };
  const isMutual =
    attacker.type === target.type && isLegalMove(targetToMove, { from: move.to, to: move.from });
  if (isMutual) return false;
  if (STRENGTH[target.type] > STRENGTH[attacker.type]) return true;

  const afterCapture = applyMove(position, move);
  return !legalMoves(afterCapture).some((reply) => reply.to === move.to);
}

function threatenedSquares(position: Position): ReadonlySet<number> {
  const captures = legalMoves(position).filter((move) => position.board[move.to]);
  return new Set(captures.filter((move) => isWinningCapture(position, move)).map((move) => move.to));
}

/** Squares of enemy pieces that `move` newly threatens to win. */
export function chasedByMove(before: Position, move: Move): number[] {
  const after = applyMove(before, move);
  if (isInCheck(after, after.turn)) return [];
  const already = threatenedSquares(before);
  const threatened = threatenedSquares({ ...after, turn: before.turn });
  return [...threatened].filter((square) => !already.has(square));
}
