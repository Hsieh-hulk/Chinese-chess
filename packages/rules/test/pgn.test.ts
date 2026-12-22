import { expect, test } from 'vitest';
import { replayGame, START_FEN, toPgn } from '../src/index.ts';

test('exports a game with its players, result and ICCS moves', () => {
  const game = replayGame(START_FEN, ['h2e2', 'h9g7', 'h0g2']);
  expect(toPgn(game, { red: '棋友 "1"', black: 'B', date: new Date('2026-12-23T18:00:00Z'), winner: 'red' })).toBe(
    [
      '[Game "Chinese Chess"]', '[Event "?"]', '[Date "2026.12.23"]', '[Red "棋友 \\"1\\""]', '[Black "B"]',
      '[Result "1-0"]', '[Format "ICCS"]', '', '1. H2-E2 H9-G7', '2. H0-G2', '1-0', '',
    ].join('\n'),
  );
});

test.each([['black', '0-1'], [null, '1/2-1/2'], [undefined, '*']] as const)('winner %s is written %s', (winner, result) => {
  const pgn = toPgn(replayGame(START_FEN, []), { red: 'a', black: 'b', date: new Date(0), winner });
  expect(pgn).toContain(`[Result "${result}"]`);
});

test('a game from another position records it', () => {
  const fen = '4k4/9/9/9/9/9/9/9/R8/3K5 b - - 0 1';
  const pgn = toPgn(replayGame(fen, ['e9e8', 'a1a2']), { red: 'a', black: 'b', date: new Date(0), winner: null });
  expect(pgn).toContain(`[FEN "${fen}"]`);
  expect(pgn).toContain('1. ... E9-E8\n2. A1-A2');
});
