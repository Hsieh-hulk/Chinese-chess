import { canStandOn, fileOf, hasCrossedRiver, isOnBoard, rankOf, squareAt } from './squares.ts';
import { opponentOf, type Board, type Move, type Piece, type Position, type Side } from './types.ts';

type Step = readonly [file: number, rank: number];

const ORTHOGONAL: readonly Step[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAGONAL: readonly Step[] = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

/** Squares a step away, skipping those off the board. */
function neighbour(square: number, [df, dr]: Step, distance = 1): number | null {
  const file = fileOf(square) + df * distance;
  const rank = rankOf(square) + dr * distance;
  return isOnBoard(file, rank) ? squareAt(file, rank) : null;
}

function ray(square: number, step: Step): number[] {
  const squares: number[] = [];
  for (let next = neighbour(square, step); next !== null; next = neighbour(next, step)) squares.push(next);
  return squares;
}

function rookTargets(board: Board, square: number): number[] {
  return ORTHOGONAL.flatMap((step) => {
    const line = ray(square, step);
    const blocker = line.findIndex((s) => board[s]);
    return blocker === -1 ? line : line.slice(0, blocker + 1);
  });
}

function cannonTargets(board: Board, square: number): number[] {
  return ORTHOGONAL.flatMap((step) => {
    const line = ray(square, step);
    const screen = line.findIndex((s) => board[s]);
    if (screen === -1) return line;
    const target = line.slice(screen + 1).find((s) => board[s]);
    return target === undefined ? line.slice(0, screen) : [...line.slice(0, screen), target];
  });
}

function horseTargets(board: Board, square: number): number[] {
  return ORTHOGONAL.flatMap((step) => {
    const leg = neighbour(square, step);
    if (leg === null || board[leg]) return [];
    return DIAGONAL.filter(([df, dr]) => df * step[0] + dr * step[1] === 1)
      .map((diagonal) => neighbour(leg, diagonal))
      .filter((s) => s !== null);
  });
}

function elephantTargets(board: Board, square: number, side: Side): number[] {
  return DIAGONAL.flatMap((step) => {
    const eye = neighbour(square, step);
    const target = neighbour(square, step, 2);
    if (eye === null || target === null || board[eye]) return [];
    return canStandOn('elephant', side, fileOf(target), rankOf(target)) ? [target] : [];
  });
}

function pawnTargets(square: number, side: Side): number[] {
  const forward: Step = [0, side === 'red' ? 1 : -1];
  const steps: readonly Step[] = hasCrossedRiver(rankOf(square), side) ? [forward, [1, 0], [-1, 0]] : [forward];
  return steps.map((step) => neighbour(square, step)).filter((s) => s !== null);
}

function palaceTargets(square: number, piece: Piece, steps: readonly Step[]): number[] {
  return steps
    .map((step) => neighbour(square, step))
    .filter((s) => s !== null)
    .filter((s) => canStandOn(piece.type, piece.side, fileOf(s), rankOf(s)));
}

function targets(board: Board, square: number, piece: Piece): number[] {
  switch (piece.type) {
    case 'rook':
      return rookTargets(board, square);
    case 'cannon':
      return cannonTargets(board, square);
    case 'horse':
      return horseTargets(board, square);
    case 'elephant':
      return elephantTargets(board, square, piece.side);
    case 'pawn':
      return pawnTargets(square, piece.side);
    case 'advisor':
      return palaceTargets(square, piece, DIAGONAL);
    case 'king':
      return palaceTargets(square, piece, ORTHOGONAL);
  }
}

/** Moves that follow each piece's pattern, ignoring the safety of the own king. */
function pseudoMoves(board: Board, side: Side, onlyFrom?: number): Move[] {
  return board.flatMap((piece, from) => {
    if (piece?.side !== side || (onlyFrom !== undefined && from !== onlyFrom)) return [];
    return targets(board, from, piece)
      .filter((to) => board[to]?.side !== side)
      .map((to) => ({ from, to }));
  });
}

const findKing = (board: Board, side: Side): number =>
  board.findIndex((piece) => piece?.type === 'king' && piece.side === side);

function kingsFaceEachOther(board: Board): boolean {
  const red = findKing(board, 'red');
  const firstAhead = ray(red, [0, 1]).find((s) => board[s]);
  return firstAhead !== undefined && board[firstAhead]?.type === 'king';
}

function isKingAttacked(board: Board, side: Side): boolean {
  const king = findKing(board, side);
  return kingsFaceEachOther(board) || pseudoMoves(board, opponentOf(side)).some((move) => move.to === king);
}

function movePiece(board: Board, move: Move): Board {
  return board.with(move.to, board[move.from] ?? null).with(move.from, null);
}

export const isInCheck = (position: Position, side: Side): boolean => isKingAttacked(position.board, side);

export function legalMoves(position: Position, from?: number): Move[] {
  return pseudoMoves(position.board, position.turn, from).filter(
    (move) => !isKingAttacked(movePiece(position.board, move), position.turn),
  );
}

export const isLegalMove = (position: Position, move: Move): boolean =>
  legalMoves(position, move.from).some((legal) => legal.to === move.to);

/** Plays a move without checking its legality. */
export function applyMove(position: Position, move: Move): Position {
  return {
    board: movePiece(position.board, move),
    turn: opponentOf(position.turn),
    halfmoveClock: position.board[move.to] ? 0 : position.halfmoveClock + 1,
    fullmoveNumber: position.fullmoveNumber + (position.turn === 'black' ? 1 : 0),
  };
}
