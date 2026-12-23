import type { Side } from '@xiangqi/rules';
import { useEffect, useRef } from 'react';

/** A move as it appears in the record. */
export interface NotedMove {
  readonly side: Side;
  /** Colour of the mover's pieces, where that is not the side. */
  readonly color?: Side;
  readonly notation: string;
}

export const DARK_HINT = '點一下蓋住的棋子就會翻開。翻開後，點選自己的棋子，再點選要走到的位置。';

interface MoveListProps {
  readonly history: readonly NotedMove[];
  /** Tells how to begin, while nothing has been played. */
  readonly hint?: string;
  /** With `onSelect`, every move is a button and `current` marks how many have been played. */
  readonly current?: number;
  readonly onSelect?: (ply: number) => void;
}

export function MoveList({ history, hint = '紅方先行。點選棋子，再點選要走到的位置。', current, onSelect }: MoveListProps) {
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const marked = list.querySelector<HTMLElement>('[aria-current]');
    if (current === undefined) list.scrollTop = list.scrollHeight;
    else if (marked) list.scrollTop = marked.offsetTop - list.clientHeight / 2;
    else list.scrollTop = 0;
  }, [history.length, current]);

  // A game loaded with black to move leaves red's first cell empty.
  const cells = history[0]?.side === 'black' ? [null, ...history] : history;
  const offset = cells.length - history.length;
  const rounds = Array.from({ length: Math.ceil(cells.length / 2) }, (_, i) => cells.slice(i * 2, i * 2 + 2));

  return (
    <div className="moves">
      {history.length === 0 && <p className="moves-empty">{hint}</p>}
      <ol ref={listRef} aria-label="棋譜" tabIndex={0}>
        {rounds.map((round, i) => (
          <li key={i}>
            <span className="move-number">{i + 1}</span>
            {round.map((entry, side) => {
              const ply = i * 2 + side + 1 - offset;
              const className = entry ? `move-${entry.color ?? entry.side}` : undefined;
              return entry && onSelect ? (
                <button
                  key={side}
                  type="button"
                  className={className}
                  aria-current={ply === current ? 'step' : undefined}
                  onClick={() => onSelect(ply)}
                >
                  {entry.notation}
                </button>
              ) : (
                <span key={side} className={className}>{entry?.notation}</span>
              );
            })}
          </li>
        ))}
      </ol>
    </div>
  );
}
