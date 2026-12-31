import { memo } from 'react';
import type { Point } from './geometry.ts';

/** Positions a CELL-sized piece wrapper at a board point using GPU-friendly translate3d percentages. */
export const pieceTransform = (point: Point, cellSize: number): string =>
  `translate3d(${((point.x - cellSize / 2) / cellSize) * 100}%, ${((point.y - cellSize / 2) / cellSize) * 100}%, 0)`;

interface BoardPieceProps {
  readonly glyph?: string;
  readonly showBack?: boolean;
}

/** GPU-composited HTML piece supporting crisp 2-sided 3D flips, lifts, and drags. */
export const BoardPiece = memo(function BoardPiece({ glyph, showBack = false }: BoardPieceProps) {
  return (
    <>
      <span className="piece-shadow-el" />
      <div className="piece-flipper">
        {showBack && (
          <div className="piece-side piece-side-back">
            <span className="piece-disc piece-back-disc">
              <span className="piece-back-face" />
              <svg className="piece-back-emblem" viewBox="-29 -29 58 58" aria-hidden="true">
                <circle className="piece-back-medallion" r={13.9} />
                <path
                  className="piece-back-emblem-path"
                  d="M-7.1 -7.1H7.1V7.1H-7.1Z M0 -9.9L9.9 0L0 9.9L-9.9 0Z"
                />
                <circle className="piece-back-dot" r={2.6} />
              </svg>
            </span>
          </div>
        )}
        {glyph !== undefined && (
          <div className="piece-side piece-side-front">
            <span className="piece-disc piece-front-disc">
              <span className="piece-face" />
              <span className="piece-glyph">{glyph}</span>
            </span>
          </div>
        )}
      </div>
    </>
  );
});
