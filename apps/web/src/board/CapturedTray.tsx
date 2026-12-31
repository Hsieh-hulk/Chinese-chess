import { pieceName, type Piece, type Side } from '@xiangqi/rules';
import { memo } from 'react';

interface CapturedTrayProps {
  readonly captor: Side;
  readonly pieces: readonly Piece[];
  readonly slot: 'top' | 'bottom' | 'left' | 'right';
  readonly advantage?: number;
  readonly label?: string;
  readonly ariaLabel?: string;
}

/** Shows the pieces one side has taken, replacing abstract board coordinates. */
export const CapturedTray = memo(function CapturedTray({
  captor,
  pieces,
  slot,
  advantage = 0,
  label = captor === 'red' ? '紅吃' : '黑吃',
  ariaLabel = captor === 'red' ? '紅方吃子' : '黑方吃子',
}: CapturedTrayProps) {
  return (
    <aside
      className={`captured-tray captured-${captor} captured-slot-${slot}`}
      aria-label={ariaLabel}
    >
      <div className="captured-header">
        <span className="captured-label">{label}</span>
        <span className="captured-count" aria-hidden="true">{pieces.length}</span>
        {advantage > 0 && (
          <span className="captured-advantage" aria-label={`子力領先 ${advantage} 分`}>
            +{advantage}
          </span>
        )}
      </div>
      <ul className="captured-pieces">
        {pieces.map((piece, index) => (
          <li key={`${piece.side}-${piece.type}-${index}`} className={`captured-token piece-${piece.side}`}>
            {pieceName(piece)}
          </li>
        ))}
      </ul>
    </aside>
  );
});
