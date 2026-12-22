import { fileOf, FILES, formatSquare, rankOf, relativeRank } from './squares.ts';
import type { Move, Piece, PieceType, Position, Side } from './types.ts';

const NAMES: Readonly<Record<Side, Readonly<Record<PieceType, string>>>> = {
  red: { king: '帥', advisor: '仕', elephant: '相', horse: '傌', rook: '俥', cannon: '炮', pawn: '兵' },
  black: { king: '將', advisor: '士', elephant: '象', horse: '馬', rook: '車', cannon: '包', pawn: '卒' },
};

const CHINESE_DIGITS = '一二三四五六七八九';

export const pieceName = (piece: Piece): string => NAMES[piece.side][piece.type];

const numeral = (value: number, side: Side): string =>
  side === 'red' ? CHINESE_DIGITS.charAt(value - 1) : String(value);

/** Files are counted from each player's own right-hand side. */
const fileNumber = (square: number, side: Side): number =>
  side === 'red' ? FILES - fileOf(square) : fileOf(square) + 1;

/** Squares of identical pieces sharing a file, grouped by file, front piece first. */
function tandems(position: Position, piece: Piece): number[][] {
  const squares = position.board.flatMap((other, square) =>
    other?.side === piece.side && other.type === piece.type ? [square] : [],
  );
  return Array.from({ length: FILES }, (_, file) => squares.filter((square) => fileOf(square) === file))
    .filter((group) => group.length > 1)
    .map((group) => group.toSorted((a, b) => relativeRank(rankOf(b), piece.side) - relativeRank(rankOf(a), piece.side)));
}

function orderLabel(index: number, count: number): string {
  if (count === 2) return '前後'.charAt(index);
  if (count === 3) return '前中後'.charAt(index);
  return CHINESE_DIGITS.charAt(index);
}

function describePiece(position: Position, piece: Piece, from: number): string {
  const name = pieceName(piece);
  const file = numeral(fileNumber(from, piece.side), piece.side);
  // Advisors and elephants on one file are told apart by direction alone.
  if (piece.type === 'advisor' || piece.type === 'elephant') return name + file;

  const groups = tandems(position, piece);
  const group = groups.find((squares) => squares.includes(from));
  if (!group) return name + file;
  return orderLabel(group.indexOf(from), group.length) + (groups.length > 1 ? file : name);
}

/** Traditional notation such as 炮二平五, relative to the position before the move. */
export function toChineseNotation(position: Position, move: Move): string {
  const piece = position.board[move.from];
  if (!piece) throw new Error(`No piece on ${formatSquare(move.from)}`);

  const { side, type } = piece;
  const advance = relativeRank(rankOf(move.to), side) - relativeRank(rankOf(move.from), side);
  const movesDiagonally = type === 'horse' || type === 'elephant' || type === 'advisor';
  const direction = advance === 0 ? '平' : advance > 0 ? '進' : '退';
  const amount = advance === 0 || movesDiagonally ? fileNumber(move.to, side) : Math.abs(advance);
  return describePiece(position, piece, move.from) + direction + numeral(amount, side);
}
