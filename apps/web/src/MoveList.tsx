import type { HistoryEntry } from '@xiangqi/rules';
import { useEffect, useRef } from 'react';

export function MoveList({ history }: { history: readonly HistoryEntry[] }) {
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [history.length]);

  // A game loaded with black to move leaves red's first cell empty.
  const cells = history[0]?.side === 'black' ? [null, ...history] : history;
  const rounds = Array.from({ length: Math.ceil(cells.length / 2) }, (_, i) => cells.slice(i * 2, i * 2 + 2));

  return (
    <div className="moves">
      {history.length === 0 && <p className="moves-empty">紅方先行。點選棋子，再點選要走到的位置。</p>}
      <ol ref={listRef} aria-label="棋譜" tabIndex={0}>
        {rounds.map((round, i) => (
          <li key={i}>
            <span className="move-number">{i + 1}</span>
            {round.map((entry, side) => (
              <span key={side} className={entry ? `move-${entry.side}` : undefined}>
                {entry?.notation}
              </span>
            ))}
          </li>
        ))}
      </ol>
    </div>
  );
}
