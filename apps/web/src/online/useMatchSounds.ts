import type { Game } from '@xiangqi/rules';
import { useEffect, useRef } from 'react';
import { cueFor, type Cue } from '../sound/cues.ts';

export type PlayCue = ((cue: Cue) => void) | undefined;

/** Plays a sound whenever the game has moved on, whoever caused it. Null while still loading. */
export function useMatchSounds(game: Game | null, isOver: boolean, playCue: PlayCue): void {
  const heard = useRef<{ plies: number; isOver: boolean } | null>(null);
  useEffect(() => {
    if (!game) return;
    const plies = game.history.length;
    const before = heard.current;
    heard.current = { plies, isOver };
    // What had happened before the page was opened is not news.
    if (!before) return;
    if (isOver && !before.isOver) return playCue?.('end');
    const cue = plies > before.plies ? cueFor(game) : null;
    if (cue && !isOver) playCue?.(cue);
  }, [game, isOver, playCue]);
}
