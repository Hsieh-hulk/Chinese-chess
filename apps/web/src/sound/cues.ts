import type { Game } from '@xiangqi/rules';

export type Cue = 'move' | 'capture' | 'check' | 'end';

/** The sound for the latest move, or null when nothing has been played. */
export function cueFor(game: Game): Cue | null {
  const latest = game.history.at(-1);
  if (!latest) return null;
  if (game.result) return 'end';
  if (latest.check) return 'check';
  return latest.captured ? 'capture' : 'move';
}
