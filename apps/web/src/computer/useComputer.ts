import type { Level } from '@xiangqi/ai';
import type { Side } from '@xiangqi/rules';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { Thinker } from './computer.ts';

/** Even a quick answer waits this long, so that the own move can be taken in first. */
const MIN_THINKING_MS = 600;

export interface Opponent<Played, Choice> {
  readonly createComputer: () => Thinker<Played, Choice>;
  readonly level: Level;
  readonly levelName: string;
  /** The side the person plays. */
  readonly human: Side;
}

interface Turned {
  readonly position: { readonly turn: Side };
  readonly result: object | null;
}

/** Asks the computer for a move whenever it is its turn. Returns whether it has failed. */
export function useComputer<Played extends Turned, Choice>(
  opponent: Opponent<Played, Choice> | undefined, game: Played, onMove: (choice: Choice) => void,
): boolean {
  const [hasFailed, setHasFailed] = useState(false);
  const computer = useRef<Thinker<Played, Choice> | null>(null);
  const createComputer = opponent?.createComputer;
  const level = opponent?.level;
  const isItsTurn = opponent !== undefined && !game.result && game.position.turn !== opponent.human;
  const answer = useEffectEvent(onMove);

  useEffect(() => {
    if (!createComputer) return;
    const created = createComputer();
    computer.current = created;
    return () => created.close();
  }, [createComputer]);

  useEffect(() => {
    if (!isItsTurn || !level || !computer.current) return;
    let isCurrent = true;
    const pause = new Promise((resolve) => setTimeout(resolve, MIN_THINKING_MS));
    Promise.all([computer.current.choose(game, level), pause]).then(
      ([choice]) => {
        if (isCurrent && choice) answer(choice);
      },
      (error: unknown) => {
        console.error('The computer could not move', error);
        if (isCurrent) setHasFailed(true);
      },
    );
    return () => void (isCurrent = false);
  }, [isItsTurn, level, game]);

  return hasFailed;
}
