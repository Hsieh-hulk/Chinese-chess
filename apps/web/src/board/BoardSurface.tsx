import { FILES, RANKS } from '@xiangqi/rules';
import { memo } from 'react';
import { columnX, rowY, VIEW_HEIGHT, VIEW_WIDTH } from './geometry.ts';

const GRAIN_LINES = 24;

/** Small deterministic generator, so the wood grain looks identical on every render. */
function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

function createGrain(width: number, height: number): { d: string; opacity: number; strokeWidth: number }[] {
  const random = createRandom(17);
  return Array.from({ length: GRAIN_LINES }, (_, i) => {
    const y0 = ((i + 0.35 + random() * 0.3) / GRAIN_LINES) * height;
    const amp = 4 + random() * 14;
    const drift = (random() - 0.5) * 16;
    const c1x = width * (0.25 + random() * 0.15);
    const c2x = width * (0.6 + random() * 0.15);
    const d = `M0 ${y0.toFixed(1)} C${c1x.toFixed(1)} ${(y0 + amp).toFixed(1)}, ${c2x.toFixed(1)} ${(y0 - amp).toFixed(1)}, ${width} ${(y0 + drift).toFixed(1)}`;
    return {
      d,
      opacity: Number((0.08 + random() * 0.11).toFixed(2)),
      strokeWidth: Number((1.1 + random() * 2.2).toFixed(1)),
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
const FRAME_INSET = 10;

/** Shared SVG gradients and wood-grain pattern for boards and turned wooden pieces. */
export const PieceDefs = memo(function PieceDefs() {
  return (
    <defs aria-hidden="true">
      <linearGradient id="board-wood" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#f4d8a8" />
        <stop offset="48%" stopColor="#e6be7f" />
        <stop offset="100%" stopColor="#d4a05b" />
      </linearGradient>
      <pattern id="wood-grain-pattern" width="120" height="48" patternUnits="userSpaceOnUse">
        <path d="M0 6 C30 2, 70 10, 120 6" fill="none" stroke="#6e3e15" strokeWidth="1" strokeOpacity="0.12" />
        <path d="M0 16 C40 20, 80 12, 120 16" fill="none" stroke="#6e3e15" strokeWidth="1.2" strokeOpacity="0.1" />
        <path d="M0 27 C35 23, 85 31, 120 27" fill="none" stroke="#6e3e15" strokeWidth="0.9" strokeOpacity="0.16" />
        <path d="M0 39 C45 43, 75 35, 120 39" fill="none" stroke="#6e3e15" strokeWidth="1.1" strokeOpacity="0.09" />
      </pattern>
      <radialGradient id="piece-wood-face" cx="38%" cy="32%" r="68%">
        <stop offset="0%" stopColor="#f8e4c4" />
        <stop offset="58%" stopColor="#e5b980" />
        <stop offset="100%" stopColor="#bf8242" />
      </radialGradient>
      <radialGradient id="piece-wood-inner" cx="38%" cy="32%" r="68%">
        <stop offset="0%" stopColor="#fdf2df" />
        <stop offset="60%" stopColor="#f1cfa0" />
        <stop offset="100%" stopColor="#dea665" />
      </radialGradient>
      <radialGradient id="piece-wood-back" cx="35%" cy="30%" r="70%">
        <stop offset="0%" stopColor="#966034" />
        <stop offset="56%" stopColor="#6b3e1c" />
        <stop offset="100%" stopColor="#44240d" />
      </radialGradient>
    </defs>
  );
});

interface WoodPieceProps {
  readonly radius: number;
  readonly glyph?: string;
}

/** Carved wooden piece with beveled rim, traditional fretwork ring, and optional wood-back emblem. */
export function WoodPiece({ radius, glyph }: WoodPieceProps) {
  const emblem = radius * 0.22;
  const innerEmblem = emblem * 0.45;
  return (
    <>
      <circle className="piece-shadow" r={radius} cy={3.5} />
      <circle className="piece-body" r={radius} />
      <circle className="piece-grain" r={radius - 1} />
      <circle className="piece-bevel" r={radius - 2} />
      <circle className="piece-fret-outer" r={radius * 0.84} />
      <circle className="piece-fret-band" r={radius * 0.77} />
      <circle className="piece-fret-inner" r={radius * 0.7} />
      {glyph !== undefined ? (
        <>
          <circle className="piece-face" r={radius * 0.69} />
          <text className="piece-glyph">{glyph}</text>
        </>
      ) : (
        <>
          <circle className="piece-back-medallion" r={radius * 0.36} />
          <path
            className="piece-back-emblem"
            d={`M0 ${-emblem} L${emblem} 0 L0 ${emblem} L${-emblem} 0 Z M0 ${-innerEmblem} L${innerEmblem} 0 L0 ${innerEmblem} L${-innerEmblem} 0 Z`}
          />
        </>
      )}
    </>
  );
}

interface WoodSurfaceProps {
  readonly width: number;
  readonly height: number;
  readonly grid: string;
  readonly frame?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
}

/** A warm hardwood board top with subtle grain lines and an engraved border frame. */
export const WoodSurface = memo(function WoodSurface({ width, height, grid, frame }: WoodSurfaceProps) {
  const grain = createGrain(width, height);
  return (
    <g aria-hidden="true">
      <rect className="board-wood" width={width} height={height} />
      <rect className="board-wood-grain-overlay" width={width} height={height} fill="url(#wood-grain-pattern)" />
      {grain.map((line, i) => (
        <path
          key={i}
          className="board-grain"
          d={line.d}
          strokeOpacity={line.opacity}
          strokeWidth={line.strokeWidth}
        />
      ))}
      <rect
        className="board-bevel"
        x={FRAME_INSET / 2}
        y={FRAME_INSET / 2}
        width={width - FRAME_INSET}
        height={height - FRAME_INSET}
        rx={4}
      />
      {frame && (
        <rect
          className="board-outer-frame"
          x={frame.x}
          y={frame.y}
          width={frame.width}
          height={frame.height}
        />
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
