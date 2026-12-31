import {
  darkRequests, legalMoves, type DarkGame, type DarkRequest, type Game, type Move, type PieceType,
} from '@xiangqi/rules';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

export const TURN_SECONDS = 20;
export const URGENT_SECONDS = 5;
export const MAX_CONSECUTIVE_TIMEOUTS = 3;

export const TURN_SECOND_OPTIONS = [
  { value: 20, label: '20 秒' },
  { value: 45, label: '45 秒' },
  { value: 0, label: '不限時' },
] as const;

const TICK_MS = 200;

const DARK_RANK_VALUE: Readonly<Record<PieceType, number>> = {
  king: 7,
  advisor: 6,
  elephant: 5,
  rook: 4,
  horse: 3,
  cannon: 2,
  pawn: 1,
};

const XIANGQI_VALUE: Readonly<Record<PieceType, number>> = {
  king: 100,
  rook: 9,
  cannon: 5,
  horse: 4,
  advisor: 2,
  elephant: 2,
  pawn: 1,
};

const pickOne = <T,>(items: readonly T[], random: () => number): T | null =>
  items.length === 0 ? null : items[Math.floor(random() * items.length)]!;

/** Picks a legal dark chess action when the turn timer expires: capture > flip > move. */
export function pickAutoDarkRequest(game: DarkGame, random: () => number = Math.random): DarkRequest | null {
  if (game.result) return null;
  const requests = darkRequests(game.position);
  if (requests.length === 0) return null;

  let bestCapture: DarkRequest | null = null;
  let bestValue = -1;
  const flips: DarkRequest[] = [];
  const quietMoves: DarkRequest[] = [];

  for (const request of requests) {
    if (request.kind === 'flip') {
      flips.push(request);
      continue;
    }
    const target = game.position.board[request.to];
    if (target && target !== 'hidden') {
      const value = DARK_RANK_VALUE[target.type];
      if (value > bestValue) {
        bestValue = value;
        bestCapture = request;
      }
      continue;
    }
    quietMoves.push(request);
  }

  return bestCapture ?? pickOne(flips, random) ?? pickOne(quietMoves, random);
}

/** Picks a legal xiangqi move when the turn timer expires, preferring the highest-value capture. */
export function pickAutoXiangqiMove(game: Game, random: () => number = Math.random): Move | null {
  if (game.result) return null;

  let bestCapture: Move | null = null;
  let bestValue = -1;
  const quietMoves: Move[] = [];

  for (let square = 0; square < game.position.board.length; square++) {
    for (const move of legalMoves(game.position, square)) {
      const target = game.position.board[move.to];
      if (target) {
        const value = XIANGQI_VALUE[target.type];
        if (value > bestValue) {
          bestValue = value;
          bestCapture = move;
        }
        continue;
      }
      quietMoves.push(move);
    }
  }

  return bestCapture ?? pickOne(quietMoves, random);
}

export interface TurnCountdownOptions {
  readonly enabled: boolean;
  readonly turnKey: string;
  readonly seconds?: number;
  readonly onTimeout: () => void;
}

/** Tracks remaining whole seconds for the active turn and calls `onTimeout` once when it hits 0. */
export function useTurnCountdown({
  enabled,
  turnKey,
  seconds = TURN_SECONDS,
  onTimeout,
}: TurnCountdownOptions): number {
  const [timer, setTimer] = useState<{ readonly key: string; readonly left: number }>({
    key: turnKey,
    left: seconds,
  });
  const firedKeyRef = useRef<string | null>(null);
  const expire = useEffectEvent(onTimeout);

  useEffect(() => {
    if (!enabled) return;
    const deadline = Date.now() + seconds * 1000;
    const id = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setTimer((prev) => (prev.key === turnKey && prev.left === remaining ? prev : { key: turnKey, left: remaining }));
      if (remaining === 0 && firedKeyRef.current !== turnKey) {
        firedKeyRef.current = turnKey;
        clearInterval(id);
        expire();
      }
    }, TICK_MS);
    return () => clearInterval(id);
  }, [enabled, turnKey, seconds]);

  return enabled && timer.key === turnKey ? timer.left : seconds;
}
