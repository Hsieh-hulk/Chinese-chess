import type { Piece } from '@xiangqi/rules';

export type Cue = 'select' | 'flip' | 'move' | 'capture' | 'check' | 'end';

/** What the sounds depend on, in either kind of game. */
export interface Audible {
  readonly history: readonly {
    readonly captured: Piece | null;
    readonly check?: boolean;
    readonly action?: { readonly kind: 'flip' | 'move' };
  }[];
  readonly result: object | null;
}

/** The sound for the latest move, or null when nothing has been played. */
export function cueFor(game: Audible): Cue | null {
  const latest = game.history.at(-1);
  if (!latest) return null;
  if (game.result) return 'end';
  if (latest.check) return 'check';
  if (latest.captured) return 'capture';
  return latest.action?.kind === 'flip' ? 'flip' : 'move';
}
