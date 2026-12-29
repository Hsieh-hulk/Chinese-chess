import { FILES, RANKS } from '@xiangqi/rules';
import { memo } from 'react';
import { columnX, rowY, VIEW_HEIGHT, VIEW_WIDTH } from './geometry.ts';

const GRAIN_LINES = 24;

/** Four open corner brackets marking a square without covering the wood underneath. */
export function cornerBracketsPath(x: number, y: number, size: number): string {
  const half = size / 2;
  const arm = size * 0.22;
  const left = x - half;
  const right = x + half;
  const top = y - half;
  const bottom = y + half;
  return [
    `M${left} ${top + arm}V${top}H${left + arm}`,
    `M${right - arm} ${top}H${right}V${top + arm}`,
    `M${left} ${bottom - arm}V${bottom}H${left + arm}`,
    `M${right - arm} ${bottom}H${right}V${bottom - arm}`,
  ].join('');
}

/** Small deterministic generator, so the wood grain looks identical on every render. */
function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Deterministic vertical wood-grain curves spanning from y=0 to y=height. */
export function verticalGrainPaths(
  width: number,
  height: number,
): { d: string; opacity: number; strokeWidth: number }[] {
  const random = createRandom(19);
  return Array.from({ length: GRAIN_LINES }, (_, i) => {
    const x0 = clamp(((i + 0.35 + random() * 0.3) / GRAIN_LINES) * width, 0, width);
    const amp = 4 + random() * 14;
    const drift = (random() - 0.5) * 14;
    const c1x = clamp(x0 + amp, 0, width);
    const c1y = height * (0.28 + random() * 0.14);
    const c2x = clamp(x0 - amp * 0.9, 0, width);
    const c2y = height * (0.62 + random() * 0.14);
    const x3 = clamp(x0 + drift, 0, width);
    const d = `M${x0.toFixed(1)} 0 C${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${x3.toFixed(1)} ${height}`;
    return {
      d,
      opacity: Number((0.04 + random() * 0.08).toFixed(2)),
      strokeWidth: Number((1.0 + random() * 2.0).toFixed(1)),
    };
  });
}

function cornerMarks(col: number, row: number): string {
  const x = columnX(col);
  const y = rowY(row);
  const gap = 5;
  const arm = 10;
  const parts: string[] = [];
  const sides: readonly (readonly [number, number])[] = [
    ...(col > 0 ? [[-1, -1], [-1, 1]] as const : []),
    ...(col < FILES - 1 ? [[1, -1], [1, 1]] as const : []),
  ];
  for (const [dx, dy] of sides) {
    parts.push(`M${x + dx * gap} ${y + dy * (gap + arm)}V${y + dy * gap}H${x + dx * (gap + arm)}`);
  }
  return parts.join('');
}

const MARK_POINTS: readonly (readonly [number, number])[] = [
  [1, 2], [7, 2], [1, 7], [7, 7],
  [0, 3], [2, 3], [4, 3], [6, 3], [8, 3],
  [0, 6], [2, 6], [4, 6], [6, 6], [8, 6],
];

function gridPath(): string {
  const right = columnX(FILES - 1);
  const bottom = rowY(RANKS - 1);
  const rows = Array.from({ length: RANKS }, (_, row) => `M${columnX(0)} ${rowY(row)}H${right}`);
  const columns = Array.from({ length: FILES }, (_, column) => {
    const x = columnX(column);
    const isEdge = column === 0 || column === FILES - 1;
    return isEdge ? `M${x} ${rowY(0)}V${bottom}` : `M${x} ${rowY(0)}V${rowY(4)}M${x} ${rowY(5)}V${bottom}`;
  });
  const palaces = [0, 7].map(
    (row) =>
      `M${columnX(3)} ${rowY(row)}L${columnX(5)} ${rowY(row + 2)}M${columnX(5)} ${rowY(row)}L${columnX(3)} ${rowY(row + 2)}`,
  );
  const marks = MARK_POINTS.map(([col, row]) => cornerMarks(col, row));
  return [...rows, ...columns, ...palaces, ...marks].join('');
}

const GRID = gridPath();
const SLAB_RADIUS = 8;

/** Shared SVG gradients, procedural vertical wood filter, and fine grain pattern. */
export const PieceDefs = memo(function PieceDefs() {
  return (
    <defs aria-hidden="true">
      <linearGradient id="board-wood" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stopColor="#f2daaa" />
        <stop offset="24%" stopColor="#ebd099" />
        <stop offset="52%" stopColor="#e2c082" />
        <stop offset="76%" stopColor="#edd29e" />
        <stop offset="100%" stopColor="#e4c488" />
      </linearGradient>
      <filter id="board-wood-grain" x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.16 0.009" numOctaves="4" seed="19" result="noise" />
        <feColorMatrix
          in="noise"
          type="matrix"
          values="0 0 0 0 0.42  0 0 0 0 0.25  0 0 0 0 0.08  0 0 0 0.46 -0.10"
        />
      </filter>
      <pattern id="wood-grain-pattern" width="44" height="120" patternUnits="userSpaceOnUse">
        <path d="M7 0 C4 32, 11 78, 7 120" fill="none" stroke="#855825" strokeWidth="0.9" strokeOpacity="0.11" />
        <path d="M18 0 C22 40, 14 82, 18 120" fill="none" stroke="#855825" strokeWidth="1.1" strokeOpacity="0.09" />
        <path d="M30 0 C27 36, 34 86, 30 120" fill="none" stroke="#855825" strokeWidth="0.85" strokeOpacity="0.12" />
        <path d="M39 0 C42 44, 36 80, 39 120" fill="none" stroke="#855825" strokeWidth="1" strokeOpacity="0.08" />
      </pattern>
      <radialGradient id="piece-wood-face" cx="34%" cy="26%" r="74%">
        <stop offset="0%" stopColor="#fff7e6" />
        <stop offset="56%" stopColor="#f2daa8" />
        <stop offset="100%" stopColor="#c8944a" />
      </radialGradient>
      <radialGradient id="piece-wood-inner" cx="36%" cy="28%" r="70%">
        <stop offset="0%" stopColor="#fff3d9" />
        <stop offset="64%" stopColor="#eed29a" />
        <stop offset="100%" stopColor="#d8aa62" />
      </radialGradient>
      <radialGradient id="piece-wood-back" cx="34%" cy="26%" r="74%">
        <stop offset="0%" stopColor="#4f7c58" />
        <stop offset="58%" stopColor="#2f5638" />
        <stop offset="100%" stopColor="#1b3622" />
      </radialGradient>
      <radialGradient id="piece-wood-back-inner" cx="36%" cy="28%" r="70%">
        <stop offset="0%" stopColor="#3e6a47" />
        <stop offset="62%" stopColor="#284c31" />
        <stop offset="100%" stopColor="#1c3823" />
      </radialGradient>
    </defs>
  );
});

interface WoodPieceProps {
  readonly radius: number;
  readonly glyph?: string;
}

/** Turned 3D wooden piece with tangible rim thickness, carved groove, and grounded contact shadow. */
export function WoodPiece({ radius, glyph }: WoodPieceProps) {
  const star = radius * 0.34;
  const square = star * 0.72;
  return (
    <g className="piece-visual">
      <circle className="piece-shadow" r={radius} cx={1.6} cy={4.6} />
      <circle className="piece-rim" r={radius} cy={2.6} />
      <circle className="piece-body" r={radius} />
      <circle className="piece-grain" r={radius - 1} />
      <circle className="piece-bevel" r={radius - 1.8} />
      <circle className="piece-groove" r={radius * 0.83} />
      <circle className="piece-groove-highlight" r={radius * 0.79} />
      {glyph !== undefined ? (
        <>
          <circle className="piece-face" r={radius * 0.77} />
          <text className="piece-glyph">{glyph}</text>
        </>
      ) : (
        <>
          <circle className="piece-back-face" r={radius * 0.77} />
          <circle className="piece-back-medallion" r={radius * 0.48} />
          <path
            className="piece-back-emblem"
            d={`M${-square} ${-square}H${square}V${square}H${-square}Z M0 ${-star}L${star} 0L0 ${star}L${-star} 0Z`}
          />
          <circle className="piece-back-dot" r={radius * 0.09} />
        </>
      )}
    </g>
  );
}

interface WoodSurfaceProps {
  readonly width: number;
  readonly height: number;
  readonly grid: string;
  readonly frame?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
}

/** Solid vertical-grain pale wood slab with chamfered bevel edges and double-line playing grid. */
export const WoodSurface = memo(function WoodSurface({ width, height, grid, frame }: WoodSurfaceProps) {
  const grain = verticalGrainPaths(width, height);
  const edge = 2.5;
  return (
    <g aria-hidden="true">
      <rect className="board-wood" width={width} height={height} rx={SLAB_RADIUS} />
      <rect className="board-wood-filter" width={width} height={height} rx={SLAB_RADIUS} filter="url(#board-wood-grain)" />
      <rect className="board-wood-grain-overlay" width={width} height={height} rx={SLAB_RADIUS} fill="url(#wood-grain-pattern)" />
      {grain.map((line, i) => (
        <path
          key={i}
          className="board-grain"
          d={line.d}
          strokeOpacity={line.opacity}
          strokeWidth={line.strokeWidth}
        />
      ))}
      <path
        className="board-slab-light"
        d={`M${edge} ${height - SLAB_RADIUS}V${SLAB_RADIUS}Q${edge} ${edge} ${SLAB_RADIUS} ${edge}H${width - SLAB_RADIUS}`}
      />
      <path
        className="board-slab-shadow"
        d={`M${width - edge} ${SLAB_RADIUS}V${height - SLAB_RADIUS}Q${width - edge} ${height - edge} ${width - SLAB_RADIUS} ${height - edge}H${SLAB_RADIUS}`}
      />
      <rect
        className="board-slab-edge"
        x={0.75}
        y={0.75}
        width={width - 1.5}
        height={height - 1.5}
        rx={SLAB_RADIUS}
      />
      {(!frame || frame.x >= 20) && (
        <rect
          className="board-bevel"
          x={6}
          y={6}
          width={width - 12}
          height={height - 12}
          rx={5}
        />
      )}
      {frame && (
        <>
          <rect
            className="board-double-frame"
            x={frame.x - 3.5}
            y={frame.y - 3.5}
            width={frame.width + 7}
            height={frame.height + 7}
          />
          <rect
            className="board-outer-frame"
            x={frame.x}
            y={frame.y}
            width={frame.width}
            height={frame.height}
          />
        </>
      )}
      <path className="board-grid" d={grid} />
    </g>
  );
});

export const BoardSurface = () => (
  <WoodSurface
    width={VIEW_WIDTH}
    height={VIEW_HEIGHT}
    grid={GRID}
    frame={{
      x: columnX(0) - 5,
      y: rowY(0) - 5,
      width: columnX(FILES - 1) - columnX(0) + 10,
      height: rowY(RANKS - 1) - rowY(0) + 10,
    }}
  />
);
