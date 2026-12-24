import { createGame, parseSquare, replayGame, START_FEN, undoMoves, type Piece } from '@xiangqi/rules';
import { describe, expect, test } from 'vitest';
import { capturedPieces } from '../src/board/captured.ts';
import { CELL, pointToSquare, squareToPoint, VIEW_HEIGHT, VIEW_WIDTH } from '../src/board/geometry.ts';
import { clientToSvgPoint, resolveTargetSquare } from '../src/board/touchTarget.ts';
import { trackPieces } from '../src/board/trackPieces.ts';
import { cueFor } from '../src/sound/cues.ts';
import { pointToDarkSquare } from '../src/dark/DarkBoard.tsx';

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

describe('capturedPieces', () => {
  test('returns empty lists for an empty history', () => {
    expect(capturedPieces([])).toEqual({ red: [], black: [] });
  });

  test('groups captures by captor and sorts strongest-first without mutating history', () => {
    const history: readonly { readonly captured: Piece | null }[] = [
      { captured: null },
      { captured: { side: 'black', type: 'pawn' } },
      { captured: { side: 'red', type: 'horse' } },
      { captured: { side: 'black', type: 'king' } },
      { captured: { side: 'black', type: 'rook' } },
      { captured: { side: 'red', type: 'king' } },
      { captured: { side: 'red', type: 'cannon' } },
      { captured: { side: 'black', type: 'advisor' } },
    ];
    const snapshot = structuredClone(history);
    const result = capturedPieces(history);
    expect(result.red.map((piece) => piece.type)).toEqual(['king', 'advisor', 'rook', 'pawn']);
    expect(result.black.map((piece) => piece.type)).toEqual(['king', 'horse', 'cannon']);
    expect(history).toEqual(snapshot);
  });
});

describe('touch target resolution', () => {
  const centerOf = (index: number) => ({ x: index * CELL + CELL / 2, y: CELL / 2 });
  const base = { centerOf, cellSize: CELL, blockedSquares: new Set<number>() };

  test('returns exact square immediately when it is a legal target', () => {
    expect(resolveTargetSquare({ ...base, point: null, exactSquare: 2, targets: new Set([2, 3]) })).toBe(2);
  });

  test('never steals a tap from a blocked square', () => {
    const nearTarget = { x: CELL * 0.99, y: CELL / 2 };
    expect(resolveTargetSquare({
      ...base,
      point: nearTarget,
      exactSquare: 0,
      targets: new Set([1]),
      blockedSquares: new Set([0]),
    })).toBeNull();
  });

  test('returns null when point is null or there are no targets', () => {
    expect(resolveTargetSquare({ ...base, point: null, exactSquare: 5, targets: new Set([1]) })).toBeNull();
    expect(resolveTargetSquare({ ...base, point: centerOf(1), exactSquare: 1, targets: new Set() })).toBeNull();
  });

  test('snaps a single nearby miss within snapFactor and rejects out-of-range taps', () => {
    const inside = { x: centerOf(1).x + CELL * 0.6, y: centerOf(1).y };
    const outside = { x: centerOf(1).x + CELL * 0.66, y: centerOf(1).y };
    expect(resolveTargetSquare({ ...base, point: inside, exactSquare: 2, targets: new Set([1]) })).toBe(1);
    expect(resolveTargetSquare({ ...base, point: outside, exactSquare: 2, targets: new Set([1]) })).toBeNull();
  });

  test('refuses ambiguous midpoints between two targets and snaps decisive hits', () => {
    const targets = new Set([0, 1]);
    // Midpoint between square 0 and 1: d1 === d2, diff === 0 < 0.22 * CELL
    const midpoint = { x: (centerOf(0).x + centerOf(1).x) / 2, y: CELL / 2 };
    expect(resolveTargetSquare({ ...base, point: midpoint, exactSquare: 2, targets })).toBeNull();

    // Closer to square 1: distance to 1 is 0.35 * CELL, distance to 0 is 0.65 * CELL -> diff = 0.30 * CELL
    const decisive = { x: centerOf(1).x - CELL * 0.35, y: CELL / 2 };
    expect(resolveTargetSquare({ ...base, point: decisive, exactSquare: 2, targets })).toBe(1);
  });
});

describe('clientToSvgPoint', () => {
  const fakeSvg = (left: number, top: number, width: number, height: number) =>
    ({ getBoundingClientRect: () => ({ left, top, width, height }) }) as unknown as SVGSVGElement;

  test('returns null for null svg, synthetic (0, 0) clicks, and zero-sized bounds', () => {
    expect(clientToSvgPoint(null, 50, 50, 100, 100)).toBeNull();
    expect(clientToSvgPoint(fakeSvg(0, 0, 200, 200), 0, 0, 100, 100)).toBeNull();
    expect(clientToSvgPoint(fakeSvg(0, 0, 0, 200), 10, 10, 100, 100)).toBeNull();
  });

  test('maps client coordinates to SVG viewBox units', () => {
    expect(clientToSvgPoint(fakeSvg(10, 20, 200, 100), 110, 45, 400, 200)).toEqual({ x: 200, y: 50 });
  });
});

describe('pointToDarkSquare', () => {
  test('maps inside points to squares 0..31 and outside points to null', () => {
    // Top-left cell (a3 = square 24) starts at (12, 12)
    expect(pointToDarkSquare({ x: 12 + CELL / 2, y: 12 + CELL / 2 })).toBe(24);
    // Bottom-right cell (h0 = square 7)
    expect(pointToDarkSquare({ x: 12 + 7 * CELL + CELL / 2, y: 12 + 3 * CELL + CELL / 2 })).toBe(7);
    expect(pointToDarkSquare({ x: 5, y: 50 })).toBeNull();
    expect(pointToDarkSquare({ x: 12 + 8 * CELL, y: 50 })).toBeNull();
    expect(pointToDarkSquare({ x: 50, y: 12 + 4 * CELL })).toBeNull();
  });
});
