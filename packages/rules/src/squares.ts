import type { Move, PieceType, Side } from './types.ts';

export const FILES = 9;
export const RANKS = 10;
export const SQUARES = FILES * RANKS;

const FILE_NAMES = 'abcdefghi';

export const fileOf = (square: number): number => square % FILES;
export const rankOf = (square: number): number => Math.floor(square / FILES);
export const squareAt = (file: number, rank: number): number => rank * FILES + file;

export const isOnBoard = (file: number, rank: number): boolean =>
  file >= 0 && file < FILES && rank >= 0 && rank < RANKS;

/** Rank counted from the given side's own back rank. */
export const relativeRank = (rank: number, side: Side): number =>
  side === 'red' ? rank : RANKS - 1 - rank;

export const hasCrossedRiver = (rank: number, side: Side): boolean => relativeRank(rank, side) >= 5;

export function isInPalace(file: number, rank: number, side: Side): boolean {
  return file >= 3 && file <= 5 && relativeRank(rank, side) <= 2;
}

/** Whether a piece could ever legally stand on this square. */
export function canStandOn(type: PieceType, side: Side, file: number, rank: number): boolean {
  const own = relativeRank(rank, side);
  switch (type) {
    case 'king':
      return isInPalace(file, rank, side);
    case 'advisor':
      return isInPalace(file, rank, side) && (file + own) % 2 === 1;
    case 'elephant':
      return own <= 4 && own % 2 === 0 && file % 2 === 0 && (file + own) % 4 === 2;
    case 'pawn':
      return own >= 5 || (own >= 3 && file % 2 === 0);
    default:
      return true;
  }
}

export const formatSquare = (square: number): string => `${FILE_NAMES[fileOf(square)]}${rankOf(square)}`;

export function parseSquare(text: string): number | null {
  if (!/^[a-i]\d$/.test(text)) return null;
  return squareAt(FILE_NAMES.indexOf(text.charAt(0)), Number(text.charAt(1)));
}

export const formatMove = (move: Move): string => formatSquare(move.from) + formatSquare(move.to);

/** Parses an ICCS move such as `h2e2`; returns null when malformed. */
export function parseMove(text: string): Move | null {
  if (text.length !== 4) return null;
  const from = parseSquare(text.slice(0, 2));
  const to = parseSquare(text.slice(2));
  return from === null || to === null || from === to ? null : { from, to };
}
