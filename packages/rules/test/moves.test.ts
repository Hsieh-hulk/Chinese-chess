import { describe, expect, test } from 'vitest';
import {
  applyMove, formatMove, isInCheck, legalMoves, parseFen, parseSquare, START_FEN, type Position,
} from '../src/index.ts';

const from = (fen: string, square: string) =>
  legalMoves(parseFen(fen), parseSquare(square)!).map((m) => formatMove(m).slice(2)).sort();

function perft(position: Position, depth: number): number {
  const moves = legalMoves(position);
  if (depth === 1) return moves.length;
  return moves.reduce((sum, move) => sum + perft(applyMove(position, move), depth - 1), 0);
}

describe('perft against published node counts', () => {
  test.each([
    [START_FEN, [44, 1920, 79666]],
    ['r1ba1a3/4kn3/2n1b4/pNp1p1p1p/4c4/6P2/P1P2R2P/1CcC5/9/2BAKAB2 w - - 0 1', [38, 1128, 43929]],
    ['1cbak4/9/n2a5/2p1p3p/5cp2/2n2N3/6PCP/3AB4/2C6/3A1K1N1 w - - 0 1', [7, 281, 8620]],
  ])('%s', (fen, counts) => {
    expect(counts.map((_, i) => perft(parseFen(fen), i + 1))).toEqual(counts);
  }, 60_000);
});

describe('piece movement', () => {
  test('horse is hobbled by an adjacent piece', () => {
    expect(from('4k4/9/9/9/9/4P4/4N4/9/9/3K5 w - - 0 1', 'e3')).toEqual(
      ['c2', 'c4', 'd1', 'f1', 'g2', 'g4'],
    );
  });

  test('elephant is blocked at its eye and cannot cross the river', () => {
    expect(from('4k4/9/9/9/9/2B6/3N5/9/9/3K5 w - - 0 1', 'c4')).toEqual(['a2']);
  });

  test('cannon needs exactly one screen to capture', () => {
    const moves = from('4k4/9/9/9/9/9/C2p1p1p1/9/9/3K5 w - - 0 1', 'a3');
    expect(moves).toContain('f3');
    expect(moves).not.toContain('d3');
    expect(moves).not.toContain('h3');
  });

  test('pawn moves sideways only after crossing the river and never backwards', () => {
    expect(from('4k4/9/9/9/9/P8/9/9/9/3K5 w - - 0 1', 'a4')).toEqual(['a5']);
    expect(from('4k4/9/9/9/P8/9/9/9/9/3K5 w - - 0 1', 'a5')).toEqual(['a6', 'b5']);
  });
});

describe('king safety', () => {
  test('the piece between facing kings is pinned to the file', () => {
    expect(from('4k4/9/9/9/9/4C4/9/9/9/4K4 w - - 0 1', 'e4').every((s) => s.startsWith('e'))).toBe(true);
  });

  test('a king may not step onto the open file of the other king', () => {
    expect(from('4k4/9/9/9/9/9/9/9/9/3K5 w - - 0 1', 'd0')).toEqual(['d1']);
  });

  test('a side in check must answer it', () => {
    const position = parseFen('4k4/9/9/9/4R4/9/9/9/9/3K5 b - - 0 1');
    expect(isInCheck(position, 'black')).toBe(true);
    expect(legalMoves(position).map(formatMove)).toEqual(['e9f9']);
  });

  test('applyMove leaves the original position untouched', () => {
    const position = parseFen(START_FEN);
    const board = [...position.board];
    applyMove(position, legalMoves(position)[0]!);
    expect(position.board).toEqual(board);
  });
});
