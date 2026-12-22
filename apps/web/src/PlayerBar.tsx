import type { Side } from '@xiangqi/rules';
import type { ReactNode } from 'react';

interface PlayerBarProps {
  readonly side: Side;
  readonly name: string;
  readonly note: string;
  readonly isActive: boolean;
  readonly isUrgent?: boolean;
  readonly children?: ReactNode;
}

export function PlayerBar({ side, name, note, isActive, isUrgent = false, children }: PlayerBarProps) {
  return (
    <div className={`player player-${side}${isActive ? ' is-active' : ''}`} data-player={side}>
      <span className="player-seal" aria-hidden="true">{side === 'red' ? '帥' : '將'}</span>
      <span className="player-name">{name}</span>
      <span className={isUrgent ? 'player-note is-urgent' : 'player-note'}>{note}</span>
      {children}
    </div>
  );
}
