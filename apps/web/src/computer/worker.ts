import { chooseMove, type Level } from '@xiangqi/ai';
import { formatMove, replayGame } from '@xiangqi/rules';

export interface Question {
  readonly id: number;
  readonly fen: string;
  readonly moves: readonly string[];
  readonly level: Level;
}

export interface Reply {
  readonly id: number;
  readonly move: string | null;
}

self.onmessage = ({ data }: MessageEvent<Question>) => {
  const move = chooseMove(replayGame(data.fen, data.moves), data.level);
  self.postMessage({ id: data.id, move: move && formatMove(move) } satisfies Reply);
};
