import type { Side } from '@xiangqi/rules';
import type { ReactNode } from 'react';

interface PlayerBarProps {
  readonly side: Side;
  /** Colour of the pieces, where that is not the side; null while it is undecided. */
  readonly color?: Side | null;
  readonly name: string;
  readonly note: string;
  readonly isActive: boolean;
  readonly isUrgent?: boolean;
  readonly align?: 'left' | 'right';
  readonly children?: ReactNode;
}

const SEALS: Readonly<Record<Side, string>> = { red: '帥', black: '將' };

export function PlayerBar({
  side,
  color = side,
  name,
  note,
  isActive,
  isUrgent = false,
  align = 'left',
  children,
}: PlayerBarProps) {
  const classes = [
    'player',
    `player-${color ?? 'undecided'}`,
    isActive ? 'is-active' : '',
    align === 'right' ? 'player-right' : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={classes} data-player={side}>
      <span className="player-seal" aria-hidden="true">{color ? SEALS[color] : '？'}</span>
      <span className="player-name">{name}</span>
      <span className={isUrgent ? 'player-note is-urgent' : 'player-note'}>{note}</span>
      {children}
    </div>
  );
}
