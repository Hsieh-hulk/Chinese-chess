import type { Point } from './geometry.ts';

export interface SnapOptions {
  readonly point: Point | null;
  readonly exactSquare: number | null;
  readonly targets: ReadonlySet<number>;
  readonly blockedSquares: ReadonlySet<number>;
  readonly centerOf: (square: number) => Point;
  readonly cellSize: number;
  readonly snapFactor?: number;
  readonly marginFactor?: number;
}

/**
 * Resolves a touch/click or drop position to a legal target square.
 * Protects blocked squares (own pieces, face-down pieces) and refuses ambiguous midpoints
 * so slight thumb-edge misses snap cleanly without causing misclicks.
 */
export function resolveTargetSquare({
  point,
  exactSquare,
  targets,
  blockedSquares,
  centerOf,
  cellSize,
  snapFactor = 0.64,
  marginFactor = 0.22,
}: SnapOptions): number | null {
  if (exactSquare !== null && targets.has(exactSquare)) return exactSquare;
  if (exactSquare !== null && blockedSquares.has(exactSquare)) return null;
  if (point === null || targets.size === 0) return null;

  const maxDistance = cellSize * snapFactor;
  const candidates: { square: number; distance: number }[] = [];
  for (const square of targets) {
    const center = centerOf(square);
    const distance = Math.hypot(point.x - center.x, point.y - center.y);
    if (distance <= maxDistance) candidates.push({ square, distance });
  }

  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0]!.square;

  const sorted = candidates.toSorted((a, b) => a.distance - b.distance);
  const [first, second] = sorted;
  return second!.distance - first!.distance >= cellSize * marginFactor ? first!.square : null;
}

export interface ActionSnapOptions {
  readonly point: Point | null;
  readonly exactSquare: number | null;
  readonly actionableSquares: ReadonlySet<number>;
  readonly centerOf: (square: number) => Point;
  readonly cellSize: number;
  readonly snapFactor?: number;
  readonly marginFactor?: number;
}

/**
 * Resolves a slightly off-center tap on an empty square to an unambiguous nearby actionable piece
 * (own piece or face-down piece) without stealing direct taps on other actionable squares.
 */
export function resolveActionableSquare({
  point,
  exactSquare,
  actionableSquares,
  centerOf,
  cellSize,
  snapFactor = 0.68,
  marginFactor = 0.22,
}: ActionSnapOptions): number | null {
  if (exactSquare !== null && actionableSquares.has(exactSquare)) return exactSquare;
  if (point === null || actionableSquares.size === 0) return null;

  const maxDistance = cellSize * snapFactor;
  const candidates: { square: number; distance: number }[] = [];
  for (const square of actionableSquares) {
    const center = centerOf(square);
    const distance = Math.hypot(point.x - center.x, point.y - center.y);
    if (distance <= maxDistance) candidates.push({ square, distance });
  }

  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0]!.square;

  const sorted = candidates.toSorted((a, b) => a.distance - b.distance);
  const [first, second] = sorted;
  return second!.distance - first!.distance >= cellSize * marginFactor ? first!.square : null;
}

/**
 * Converts client viewport coordinates to SVG viewBox coordinates.
 * Returns null for synthetic clicks (0, 0) or unmounted/zero-sized SVGs so callers rely on exactSquare.
 */
export function clientToSvgPoint(
  svg: SVGSVGElement | null,
  clientX: number,
  clientY: number,
  viewWidth: number,
  viewHeight: number,
): Point | null {
  if (!svg || (clientX === 0 && clientY === 0)) return null;
  const bounds = svg.getBoundingClientRect();
  if (bounds.width === 0 || bounds.height === 0) return null;
  return {
    x: ((clientX - bounds.left) / bounds.width) * viewWidth,
    y: ((clientY - bounds.top) / bounds.height) * viewHeight,
  };
}
