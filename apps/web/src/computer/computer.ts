import type { Level } from '@xiangqi/ai';
import {
  formatMove, parseDarkRequest, parseMove, recordDark, type DarkGame, type DarkRequest, type Game, type Move,
} from '@xiangqi/rules';
import type { Question, Reply, Task } from './worker.ts';

export interface Thinker<Played, Choice> {
  choose(game: Played, level: Level): Promise<Choice | null>;
  close(): void;
}

export type Computer = Thinker<Game, Move>;
export type DarkComputer = Thinker<DarkGame, DarkRequest>;

/** Thinks in a thread of its own, so that the page stays responsive. */
function createThinker<Played, Choice>(
  describe: (game: Played) => Task, parse: (text: string) => Choice | null,
): Thinker<Played, Choice> {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const waiting = new Map<number, { resolve: (choice: Choice | null) => void; reject: (error: Error) => void }>();
  let lastId = 0;
  let failure: Error | null = null;

  worker.onmessage = ({ data }: MessageEvent<Reply>) => {
    waiting.get(data.id)?.resolve(data.move === null ? null : parse(data.move));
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
        worker.postMessage({ id: lastId, task: describe(game), level } satisfies Question);
      }),
    close: () => worker.terminate(),
  };
}

export const createComputer = (): Computer =>
  createThinker(
    (game: Game) => ({ variant: 'xiangqi', fen: game.initialFen, moves: game.history.map((entry) => formatMove(entry.move)) }),
    parseMove,
  );

export const createDarkComputer = (): DarkComputer =>
  createThinker((game: DarkGame) => ({ variant: 'dark', moves: recordDark(game) }), parseDarkRequest);
