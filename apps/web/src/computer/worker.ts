import { chooseDarkRequest, chooseMove, type Level } from '@xiangqi/ai';
import { formatDarkRequest, formatMove, replayDark, replayGame } from '@xiangqi/rules';

/** The game so far. For dark chess this is the public record, so the computer cannot peek. */
export type Task =
  | { readonly variant: 'xiangqi'; readonly fen: string; readonly moves: readonly string[] }
  | { readonly variant: 'dark'; readonly moves: readonly string[] };

export interface Question {
  readonly id: number;
  readonly task: Task;
  readonly level: Level;
}

export interface Reply {
  readonly id: number;
  readonly move: string | null;
}

function answer({ task, level }: Question): string | null {
  if (task.variant === 'dark') {
    const request = chooseDarkRequest(replayDark(task.moves), level);
    return request && formatDarkRequest(request);
  }
  const move = chooseMove(replayGame(task.fen, task.moves), level);
  return move && formatMove(move);
}

self.onmessage = ({ data }: MessageEvent<Question>) => {
  self.postMessage({ id: data.id, move: answer(data) } satisfies Reply);
};
