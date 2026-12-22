import { createGame, parseSquare, replayGame, START_FEN, undoMoves } from '@xiangqi/rules';
import { describe, expect, test } from 'vitest';
import { pointToSquare, squareToPoint, VIEW_HEIGHT, VIEW_WIDTH } from '../src/board/geometry.ts';
import { trackPieces } from '../src/board/trackPieces.ts';
import { cueFor } from '../src/sound/cues.ts';

const square = (text: string) => parseSquare(text)!;

describe('board geometry', () => {
  test('red sees a0 at the bottom left, black sees it at the top right', () => {
    const red = squareToPoint(square('a0'), false);
    const black = squareToPoint(square('a0'), true);
    expect(red.x).toBeLessThan(VIEW_WIDTH / 2);
    expect(red.y).toBeGreaterThan(VIEW_HEIGHT / 2);
    expect(black).toEqual({ x: VIEW_WIDTH - red.x, y: VIEW_HEIGHT - red.y });
  });

  test.each([false, true])('points map back to their square (flipped: %s)', (flipped) => {
    for (let s = 0; s < 90; s++) {
      const { x, y } = squareToPoint(s, flipped);
      expect(pointToSquare({ x: x + 20, y: y - 20 }, flipped)).toBe(s);
    }
  });

  test('points off the board map to nothing', () => {
    expect(pointToSquare({ x: -30, y: 100 }, false)).toBeNull();
    expect(pointToSquare({ x: 100, y: VIEW_HEIGHT + 60 }, false)).toBeNull();
  });
});

describe('trackPieces', () => {
  const at = (game: Parameters<typeof trackPieces>[0], where: string) =>
    trackPieces(game).find((p) => p.square === square(where));

  test('a piece keeps its identity as it moves and is undone', () => {
    const start = createGame();
    const moved = replayGame(START_FEN, ['h2e2']);
    expect(at(moved, 'e2')?.id).toBe(at(start, 'h2')?.id);
    expect(at(undoMoves(moved, 1), 'h2')?.id).toBe(at(start, 'h2')?.id);
  });

  test('a captured piece disappears', () => {
    const game = replayGame(START_FEN, ['h2e2', 'h9g7', 'e2e6']);
    expect(trackPieces(game)).toHaveLength(31);
    expect(at(game, 'e6')?.piece.type).toBe('cannon');
  });
});

describe('sound cues', () => {
  test.each([
    [['h2e2'], START_FEN, 'move'],
    [['h2e2', 'h9g7', 'e2e6'], START_FEN, 'capture'],
    [['a5e5'], '4k4/9/9/9/R8/9/9/9/9/5K3 w - - 0 1', 'check'],
    [['b0b9'], '3k5/R8/9/9/9/9/9/9/9/1R2K4 w - - 0 1', 'end'],
  ])('%j sounds like the most important thing that happened', (moves, fen, cue) => {
    expect(cueFor(replayGame(fen, moves))).toBe(cue);
  });

  test('a game without moves is silent', () => {
    expect(cueFor(createGame())).toBeNull();
  });
});
