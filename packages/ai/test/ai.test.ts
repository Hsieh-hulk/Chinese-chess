import { createGame, formatMove, legalMoves, parseFen, playMove, replayGame, START_FEN, type Game } from '@xiangqi/rules';
import { describe, expect, test } from 'vitest';
import { SearchBoard } from '../src/board.ts';
import { chooseMove, type Level } from '../src/index.ts';

function perft(board: SearchBoard, depth: number): number {
  let nodes = 0;
  for (const move of board.moves(false)) {
    board.make(move);
    if (!board.canCaptureKing()) nodes += depth === 1 ? 1 : perft(board, depth - 1);
    board.unmake();
  }
  return nodes;
}

const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const best = (fen: string, level: Level = 'hard') => formatMove(chooseMove(createGame(fen), level, { random: seeded(1), timeMs: 500 })!);

describe('search board', () => {
  test.each([
    [START_FEN, [44, 1920, 79666]],
    ['r1ba1a3/4kn3/2n1b4/pNp1p1p1p/4c4/6P2/P1P2R2P/1CcC5/9/2BAKAB2 w - - 0 1', [38, 1128, 43929]],
    ['1cbak4/9/n2a5/2p1p3p/5cp2/2n2N3/6PCP/3AB4/2C6/3A1K1N1 w - - 0 1', [7, 281, 8620]],
  ])('generates the published number of moves for %s', (fen, counts) => {
    expect(counts.map((_, i) => perft(new SearchBoard(parseFen(fen)), i + 1))).toEqual(counts);
  });

  test('undoing moves restores the position, its key and its score', () => {
    const board = new SearchBoard(parseFen(START_FEN));
    const before = [board.key, board.lock, board.evaluate()];
    const random = seeded(5);
    let made = 0;
    for (; made < 60; made++) {
      const moves = board.moves(false);
      board.make(moves[Math.floor(random() * moves.length)]!);
      if (board.canCaptureKing()) {
        board.unmake();
        break;
      }
    }
    while (made-- > 0) board.unmake();
    expect([board.key, board.lock, board.evaluate()]).toEqual(before);
  });
});

describe('choosing a move', () => {
  test('mates in one', () => {
    const game = createGame('3k5/R8/9/9/9/9/9/9/9/1R2K4 w - - 0 1');
    const outcome = playMove(game, chooseMove(game, 'hard', { timeMs: 200 })!);
    expect(outcome.ok && outcome.game.result).toEqual({ winner: 'red', reason: 'checkmate' });
  });

  test('sees a forced mate two moves ahead', () => {
    let game: Game = createGame('4k4/9/9/9/9/9/9/R8/1R7/3K5 w - - 0 1');
    for (let i = 0; i < 6 && !game.result; i++) {
      const move = chooseMove(game, 'hard', { random: seeded(1), timeMs: 500 })!;
      const outcome = playMove(game, move);
      if (!outcome.ok) throw new Error('illegal');
      game = outcome.game;
    }
    expect(game.result).toMatchObject({ winner: 'red' });
  });

  test('takes a rook that is left hanging, at medium strength too', () => {
    const fen = '4k4/9/9/r8/9/9/9/9/R8/3K5 w - - 0 1';
    expect(best(fen, 'medium')).toBe('a1a6');
    expect(best(fen)).toBe('a1a6');
  });

  test('does not take a protected pawn with a rook', () => {
    expect(best('4k4/9/r8/p8/9/9/9/9/R8/3K5 w - - 0 1')).not.toBe('a1a6');
  });

  test('will not lose by perpetual check when it can play on', () => {
    const game = replayGame('4k4/9/9/9/R8/9/P8/9/9/5K3 w - - 0 1', ['a5e5', 'e9d9', 'e5d5', 'd9e9', 'd5e5', 'e9d9', 'e5d5', 'd9e9']);
    const outcome = playMove(game, chooseMove(game, 'hard', { random: seeded(1), timeMs: 300 })!);
    expect(outcome.ok && outcome.game.result?.winner).not.toBe('black');
  });

  test.each(['easy', 'medium'] as const)('%s only plays legal moves through a whole game', (level) => {
    const random = seeded(3);
    let game = createGame();
    for (let ply = 0; ply < 80 && !game.result; ply++) {
      const move = chooseMove(game, level, { random, timeMs: 30 })!;
      expect(legalMoves(game.position).map(formatMove)).toContain(formatMove(move));
      const outcome = playMove(game, move);
      if (outcome.ok) game = outcome.game;
    }
  }, 30_000);

  test('a finished game has no move', () => {
    expect(chooseMove(createGame('3k5/4P4/9/9/9/9/9/9/9/4K4 b - - 0 1'), 'easy')).toBeNull();
  });

  test('hard beats easy', () => {
    const random = seeded(11);
    let game = createGame();
    for (let ply = 0; ply < 160 && !game.result; ply++) {
      const level = game.position.turn === 'red' ? 'easy' : 'hard';
      const outcome = playMove(game, chooseMove(game, level, { random, timeMs: 60 })!);
      if (outcome.ok) game = outcome.game;
    }
    expect(game.result?.winner).toBe('black');
  }, 60_000);

  test('keeps to its time', () => {
    const started = performance.now();
    chooseMove(createGame(), 'hard', { timeMs: 200 });
    expect(performance.now() - started).toBeLessThan(600);
  });
});
