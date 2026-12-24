import { pieceName, type Piece, type Side } from '@xiangqi/rules';

interface CapturedTrayProps {
  readonly captor: Side;
  readonly pieces: readonly Piece[];
  readonly slot: 'top' | 'bottom';
}

/** Shows the pieces one side has taken, replacing abstract board coordinates. */
export function CapturedTray({ captor, pieces, slot }: CapturedTrayProps) {
  return (
    <aside
      className={`captured-tray captured-${captor} captured-slot-${slot}`}
      aria-label={captor === 'red' ? '紅方吃子' : '黑方吃子'}
    >
      <div className="captured-header">
        <span className="captured-label">{captor === 'red' ? '紅吃' : '黑吃'}</span>
        <span className="captured-count" aria-hidden="true">{pieces.length}</span>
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
}
