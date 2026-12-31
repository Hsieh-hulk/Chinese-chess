import type { Side } from '@xiangqi/rules';
import { useEffect, useRef } from 'react';
import { cueFor, endCueFor, type Audible, type Cue } from '../sound/cues.ts';
import { triggerHaptic } from '../sound/haptics.ts';

export type PlayCue = ((cue: Cue) => void) | undefined;

export interface MatchSoundOptions {
  readonly result?: { readonly winner: Side | null } | null;
  readonly viewer?: Side;
}

/** Plays a sound and haptic cue whenever the game has moved on, whoever caused it. Null while still loading. */
export function useMatchSounds(
  game: Audible | null,
  isOver: boolean,
  playCue: PlayCue,
  options?: MatchSoundOptions,
): void {
  const heard = useRef<{ plies: number; isOver: boolean } | null>(null);
  const result = options?.result ?? null;
  const viewer = options?.viewer;
  useEffect(() => {
    if (!game) return;
    const plies = game.history.length;
    const before = heard.current;
    heard.current = { plies, isOver };
    // What had happened before the page was opened is not news.
    if (!before) return;
    if (isOver && !before.isOver) {
      const endCue = result && viewer ? endCueFor(result, viewer) : 'end';
      triggerHaptic(endCue);
      playCue?.(endCue);
      return;
    }
    const cue = plies > before.plies ? cueFor(game) : null;
    if (cue && !isOver) {
      if (cue !== 'check') triggerHaptic(cue);
      playCue?.(cue);
    }
  }, [game, isOver, playCue, result, viewer]);
}
