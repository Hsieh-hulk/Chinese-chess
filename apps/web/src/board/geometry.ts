import { fileOf, FILES, isOnBoard, rankOf, RANKS, squareAt } from '@xiangqi/rules';

export const CELL = 66;
export const MARGIN = 48;
export const VIEW_WIDTH = (FILES - 1) * CELL + MARGIN * 2;
export const VIEW_HEIGHT = (RANKS - 1) * CELL + MARGIN * 2;

export interface Point {
  readonly x: number;
  readonly y: number;
}

export const columnX = (column: number): number => MARGIN + column * CELL;
export const rowY = (row: number): number => MARGIN + row * CELL;

/** Turning the board by 180 degrees is its own inverse, so this maps both ways. */
const orient = (file: number, rank: number, flipped: boolean): [column: number, row: number] =>
  flipped ? [FILES - 1 - file, rank] : [file, RANKS - 1 - rank];

export function squareToPoint(square: number, flipped: boolean): Point {
  const [column, row] = orient(fileOf(square), rankOf(square), flipped);
  return { x: columnX(column), y: rowY(row) };
}

/** Nearest intersection, or null outside the board. */
export function pointToSquare({ x, y }: Point, flipped: boolean): number | null {
  const column = Math.round((x - MARGIN) / CELL);
  const row = Math.round((y - MARGIN) / CELL);
  const file = flipped ? FILES - 1 - column : column;
  const rank = flipped ? row : RANKS - 1 - row;
  return isOnBoard(file, rank) ? squareAt(file, rank) : null;
}
