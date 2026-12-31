import { createGame, parseSquare, replayGame, START_FEN, undoMoves, type Piece } from '@xiangqi/rules';
import { describe, expect, test } from 'vitest';
import { capturedPieces, materialAdvantage } from '../src/board/captured.ts';
import { CELL, pointToSquare, squareToPoint, VIEW_HEIGHT, VIEW_WIDTH } from '../src/board/geometry.ts';
import { clientToSvgPoint, resolveActionableSquare, resolveTargetSquare } from '../src/board/touchTarget.ts';
import { trackPieces } from '../src/board/trackPieces.ts';
import { cornerBracketsPath, verticalGrainPaths } from '../src/board/BoardSurface.tsx';
import { pieceTransform } from '../src/board/BoardPiece.tsx';
import { cueFor, endCueFor } from '../src/sound/cues.ts';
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

  test('endCueFor distinguishes win, lose, draw, and spectator end cues', () => {
    expect(endCueFor({ winner: 'red' })).toBe('end');
    expect(endCueFor({ winner: null })).toBe('end');
    expect(endCueFor({ winner: null }, 'red')).toBe('draw');
    expect(endCueFor({ winner: 'red' }, 'red')).toBe('win');
    expect(endCueFor({ winner: 'black' }, 'red')).toBe('lose');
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

  test('computes materialAdvantage from captured piece weights', () => {
    expect(materialAdvantage({ red: [], black: [] })).toEqual({ red: 0, black: 0 });
    expect(materialAdvantage({
      red: [{ side: 'black', type: 'rook' }, { side: 'black', type: 'pawn' }],
      black: [{ side: 'red', type: 'cannon' }],
    })).toEqual({ red: 5, black: 0 });
    expect(materialAdvantage({
      red: [{ side: 'black', type: 'pawn' }],
      black: [{ side: 'red', type: 'horse' }, { side: 'red', type: 'advisor' }],
    })).toEqual({ red: 0, black: 5 });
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

describe('resolveActionableSquare', () => {
  const centerOf = (index: number) => ({ x: index * CELL + CELL / 2, y: CELL / 2 });
  const base = { centerOf, cellSize: CELL };

  test('returns exact square immediately when it is actionable', () => {
    expect(resolveActionableSquare({ ...base, point: null, exactSquare: 2, actionableSquares: new Set([2, 3]) })).toBe(2);
  });

  test('returns null when point is null or there are no actionable squares', () => {
    expect(resolveActionableSquare({ ...base, point: null, exactSquare: 5, actionableSquares: new Set([1]) })).toBeNull();
    expect(resolveActionableSquare({ ...base, point: centerOf(1), exactSquare: 1, actionableSquares: new Set() })).toBeNull();
  });

  test('snaps a single nearby miss within snapFactor and rejects out-of-range taps', () => {
    const inside = { x: centerOf(1).x + CELL * 0.65, y: centerOf(1).y };
    const outside = { x: centerOf(1).x + CELL * 0.72, y: centerOf(1).y };
    expect(resolveActionableSquare({ ...base, point: inside, exactSquare: 2, actionableSquares: new Set([1]) })).toBe(1);
    expect(resolveActionableSquare({ ...base, point: outside, exactSquare: 2, actionableSquares: new Set([1]) })).toBeNull();
  });

  test('refuses ambiguous midpoints between two actionable squares and snaps decisive hits', () => {
    const actionableSquares = new Set([0, 1]);
    const midpoint = { x: (centerOf(0).x + centerOf(1).x) / 2, y: CELL / 2 };
    expect(resolveActionableSquare({ ...base, point: midpoint, exactSquare: 2, actionableSquares })).toBeNull();

    const decisive = { x: centerOf(1).x - CELL * 0.35, y: CELL / 2 };
    expect(resolveActionableSquare({ ...base, point: decisive, exactSquare: 2, actionableSquares })).toBe(1);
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

describe('pieceTransform', () => {
  test('converts board center points into CELL-relative translate3d percentages', () => {
    expect(pieceTransform({ x: CELL / 2, y: CELL / 2 }, CELL)).toBe('translate3d(0%, 0%, 0)');
    expect(pieceTransform({ x: CELL * 1.5, y: CELL * 2.5 }, CELL)).toBe('translate3d(100%, 200%, 0)');
    expect(pieceTransform({ x: 0, y: CELL }, CELL)).toBe('translate3d(-50%, 50%, 0)');
  });
});

describe('board ornament paths', () => {
  const pointsOf = (d: string): [number, number][] => {
    const tokens = d.match(/[MLHV]|-?\d+(?:\.\d+)?/g) ?? [];
    const points: [number, number][] = [];
    let x = 0;
    let y = 0;
    let cmd = '';
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]!;
      if (/^[MLHV]$/.test(token)) {
        cmd = token;
        continue;
      }
      const value = Number(token);
      if (cmd === 'M' || cmd === 'L') {
        x = value;
        y = Number(tokens[++i]);
        points.push([x, y]);
      } else if (cmd === 'H') {
        x = value;
        points.push([x, y]);
      } else if (cmd === 'V') {
        y = value;
        points.push([x, y]);
      }
    }
    return points;
  };

  test('cornerBracketsPath draws four symmetric corner brackets within bounds', () => {
    const path = cornerBracketsPath(100, 100, 60);
    expect(path.match(/M/g)).toHaveLength(4);
    const points = pointsOf(path);
    expect(points.length).toBeGreaterThanOrEqual(8);
    for (const [x, y] of points) {
      expect(x).toBeGreaterThanOrEqual(70);
      expect(x).toBeLessThanOrEqual(130);
      expect(y).toBeGreaterThanOrEqual(70);
      expect(y).toBeLessThanOrEqual(130);
    }
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    expect(Math.min(...xs)).toBe(70);
    expect(Math.max(...xs)).toBe(130);
    expect(Math.min(...ys)).toBe(70);
    expect(Math.max(...ys)).toBe(130);
    const pointSet = new Set(points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`));
    for (const [x, y] of points) {
      expect(pointSet.has(`${(200 - x).toFixed(2)},${y.toFixed(2)}`)).toBe(true);
      expect(pointSet.has(`${x.toFixed(2)},${(200 - y).toFixed(2)}`)).toBe(true);
    }
  });

  test('verticalGrainPaths deterministically spans board height with subtle opacities', () => {
    const first = verticalGrainPaths(624, 690);
    const second = verticalGrainPaths(624, 690);
    expect(first).toEqual(second);
    expect(first.length).toBeGreaterThanOrEqual(16);
    for (const line of first) {
      expect(line.opacity).toBeGreaterThan(0);
      expect(line.opacity).toBeLessThanOrEqual(0.14);
      const numbers = line.d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
      expect(numbers.length).toBe(8);
      const [x0, y0, c1x, , c2x, , x3, y3] = numbers;
      expect(y0).toBe(0);
      expect(y3).toBe(690);
      for (const x of [x0!, c1x!, c2x!, x3!]) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(624);
      }
    }
  });
});
