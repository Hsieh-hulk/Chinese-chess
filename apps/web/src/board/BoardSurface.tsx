import { FILES, RANKS } from '@xiangqi/rules';
import { memo } from 'react';
import { columnX, rowY, VIEW_HEIGHT, VIEW_WIDTH } from './geometry.ts';

const FLECK_COLORS = ['#b9c6bf', '#a9b8b4', '#d3c39a', '#c9b1a4', '#f6f8f5'];
const FLECK_COUNT = 260;
const FLECK_CORNERS = 5;

/** Small deterministic generator, so the stone looks the same on every render. */
function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

function createFlecks(): { points: string; color: string }[] {
  const random = createRandom(7);
  return Array.from({ length: FLECK_COUNT }, (_, i) => {
    const x = random() * VIEW_WIDTH;
    const y = random() * VIEW_HEIGHT;
    const size = 1 + random() * 3.4;
    const corners = Array.from({ length: FLECK_CORNERS }, (_, corner) => {
      const angle = (corner / FLECK_CORNERS) * Math.PI * 2 + random() * 0.7;
      const radius = size * (0.6 + random() * 0.6);
      return `${(x + Math.cos(angle) * radius).toFixed(1)},${(y + Math.sin(angle) * radius).toFixed(1)}`;
    });
    return { points: corners.join(' '), color: FLECK_COLORS[i % FLECK_COLORS.length]! };
  });
}

const FLECKS = createFlecks();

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
  return [...rows, ...columns, ...palaces].join('');
}

const GRID = gridPath();

/** A stone top with lines on it. A smaller board simply cuts the stone off. */
export const StoneSurface = memo(function StoneSurface({ grid }: { grid: string }) {
  return (
    <g aria-hidden="true">
      <rect className="board-stone" width={VIEW_WIDTH} height={VIEW_HEIGHT} />
      {FLECKS.map((fleck, i) => (
        <polygon key={i} points={fleck.points} fill={fleck.color} />
      ))}
      <path className="board-grid" d={grid} />
    </g>
  );
});

export const BoardSurface = () => <StoneSurface grid={GRID} />;
