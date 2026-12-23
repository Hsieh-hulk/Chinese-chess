import { formatDarkRequest, formatMove, type Side } from '@xiangqi/rules';
import { DarkBoard } from '../dark/DarkBoard.tsx';
import type { Played } from '../played.ts';
import { Board } from './Board.tsx';

interface PlayedBoardProps {
  readonly played: Played;
  /** Dark chess is always seen from the same side. */
  readonly flipped: boolean;
  readonly controls: readonly Side[];
  readonly announcement: string | null;
  readonly isOver: boolean;
  readonly confirmMoves?: boolean;
  /** Receives the move as it is sent to the server. */
  readonly onPlay?: (text: string) => void;
}

/** The board that belongs to the kind of game being played. */
export function PlayedBoard({ played, flipped, onPlay, isOver, ...common }: PlayedBoardProps) {
  if (played.variant === 'dark') {
    return <DarkBoard {...common} game={played.game} onRequest={(request) => onPlay?.(formatDarkRequest(request))} />;
  }
  return (
    <Board {...common} game={played.game} flipped={flipped} isOver={isOver} onMove={(move) => onPlay?.(formatMove(move))} />
  );
}
