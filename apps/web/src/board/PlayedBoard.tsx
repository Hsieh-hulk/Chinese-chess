import { formatDarkRequest, formatMove, type Side } from '@xiangqi/rules';
import { DarkBoard } from '../dark/DarkBoard.tsx';
import type { Played } from '../played.ts';
import { Board } from './Board.tsx';

interface PlayedBoardProps {
  readonly played: Played;
  /** Dark chess is always seen from the same side. */
  readonly flipped: boolean;
  /** Colour played by the bottom seat in dark chess, or null before the first flip. */
  readonly bottomColor?: Side | null;
  readonly controls: readonly Side[];
  readonly announcement: string | null;
  readonly resultDetail?: string | null;
  readonly isOver: boolean;
  readonly confirmMoves?: boolean;
  /** Receives the move as it is sent to the server. */
  readonly onPlay?: (text: string) => void;
  readonly onSelect?: () => void;
}

/** The board that belongs to the kind of game being played. */
export function PlayedBoard({ played, flipped, bottomColor, onPlay, onSelect, resultDetail = null, isOver, ...common }: PlayedBoardProps) {
  if (played.variant === 'dark') {
    return (
      <DarkBoard
        {...common}
        game={played.game}
        bottomColor={bottomColor ?? null}
        resultDetail={resultDetail}
        isOver={isOver}
        onRequest={(request) => onPlay?.(formatDarkRequest(request))}
        onSelect={onSelect}
      />
    );
  }
  return (
    <Board
      {...common}
      game={played.game}
      flipped={flipped}
      resultDetail={resultDetail}
      isOver={isOver}
      onMove={(move) => onPlay?.(formatMove(move))}
      onSelect={onSelect}
    />
  );
}
