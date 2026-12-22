import type { Level } from '@xiangqi/ai';
import { formatMove, parseMove, type Game, type Move } from '@xiangqi/rules';
import type { Question, Reply } from './worker.ts';

export interface Computer {
  choose(game: Game, level: Level): Promise<Move | null>;
  close(): void;
}

/** Thinks in a thread of its own, so that the page stays responsive. */
export function createComputer(): Computer {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const waiting = new Map<number, { resolve: (move: Move | null) => void; reject: (error: Error) => void }>();
  let lastId = 0;
  let failure: Error | null = null;

  worker.onmessage = ({ data }: MessageEvent<Reply>) => {
    waiting.get(data.id)?.resolve(data.move === null ? null : parseMove(data.move));
    waiting.delete(data.id);
  };
  worker.onerror = (event) => {
    // The file may already have failed to load before anything was asked.
    const error = new Error(event.message || 'The computer player failed');
    failure = error;
    waiting.forEach(({ reject }) => reject(error));
    waiting.clear();
  };

  return {
    choose: (game, level) =>
      new Promise((resolve, reject) => {
        if (failure) return reject(failure);
        lastId += 1;
        waiting.set(lastId, { resolve, reject });
        const moves = game.history.map((entry) => formatMove(entry.move));
        worker.postMessage({ id: lastId, fen: game.initialFen, moves, level } satisfies Question);
      }),
    close: () => worker.terminate(),
  };
}
