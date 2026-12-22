import { describe, expect, test } from 'vitest';
import { formatFen, formatMove, parseFen, parseMove, START_FEN } from '../src/index.ts';

describe('FEN', () => {
  test('round-trips the starting position', () => {
    expect(formatFen(parseFen(START_FEN))).toBe(START_FEN);
  });

  test('puts red on ranks 0 to 4 and reads the side to move', () => {
    const position = parseFen(START_FEN);
    expect(position.turn).toBe('red');
    expect(position.board[4]).toEqual({ side: 'red', type: 'king' });
    expect(position.board[85]).toEqual({ side: 'black', type: 'king' });
  });

  test('preserves the move counters', () => {
    const fen = '4k4/9/9/9/9/9/9/9/9/3K5 b - - 17 42';
    expect(formatFen(parseFen(fen))).toBe(fen);
  });

  test.each([
    ['', 'empty'],
    ['9/9/9 w - - 0 1', 'too few ranks'],
    ['4k4/9/9/9/9/9/9/9/9/3K6 w - - 0 1', 'rank too long'],
    ['4k4/9/9/9/9/9/9/9/9/3X5 w - - 0 1', 'unknown piece'],
    ['4k4/9/9/9/9/9/9/9/9/3K5 x - - 0 1', 'bad side'],
    ['4k4/9/9/9/9/9/9/9/9/3K5 w - - -1 1', 'bad counter'],
    ['9/9/9/9/9/9/9/9/9/3K5 w - - 0 1', 'missing king'],
    ['4k4/9/9/9/9/9/9/9/9/K8 w - - 0 1', 'king outside palace'],
    ['4k4/9/9/9/9/9/9/9/P8/3K5 w - - 0 1', 'pawn behind its start'],
    ['4k4/9/9/9/9/9/A8/9/9/3K5 w - - 0 1', 'advisor off its points'],
    ['4k4/9/9/9/9/9/B8/9/9/3K5 w - - 0 1', 'elephant off its points'],
    ['4k4/9/9/9/4R4/p8/9/9/9/3K5 w - - 0 1', 'king can be captured'],
    ['4k4/9/9/9/9/8P/9/9/9/4K4 w - - 0 1', 'kings facing'],
  ])('rejects %j (%s)', (fen) => {
    expect(() => parseFen(fen)).toThrow(/FEN/);
  });
});

describe('ICCS moves', () => {
  test('round-trips a move', () => {
    expect(formatMove(parseMove('h2e2')!)).toBe('h2e2');
  });

  test.each(['', 'h2', 'j2e2', 'h2e2x', 'H2E2', 'h2-e2', 'h2h2'])('rejects %j', (text) => {
    expect(parseMove(text)).toBeNull();
  });
});
