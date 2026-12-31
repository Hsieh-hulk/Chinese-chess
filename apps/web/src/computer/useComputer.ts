import type { Level } from '@xiangqi/ai';
import {
  darkRequests, legalMoves, type DarkGame, type DarkRequest, type Game, type Move, type Side,
} from '@xiangqi/rules';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { Thinker } from './computer.ts';

export type ThinkSituation = 'opening' | 'forced' | 'simple' | 'normal' | 'tactical' | 'critical';

export const SITUATION_RANGES: Readonly<Record<ThinkSituation, readonly [number, number]>> = {
  opening: [500, 850],
  forced: [450, 750],
  simple: [550, 950],
  normal: [750, 1_350],
  tactical: [1_000, 1_750],
  critical: [1_300, 2_200],
};

export const LEVEL_PACE: Readonly<Record<Level, number>> = {
  easy: 0.9,
  medium: 1.0,
  hard: 1.1,
};

export const MAX_THINK_MS = 2_400;
export const PICKUP_RANGE: readonly [number, number] = [180, 260];

/** Bell-shaped human thinking delay scaled by situation complexity and AI difficulty. */
export function humanThinkMs(level: Level, situation: ThinkSituation, random: () => number = Math.random): number {
  const [min, max] = SITUATION_RANGES[situation];
  const weight = (random() + random()) / 2;
  const scaled = (min + (max - min) * weight) * LEVEL_PACE[level];
  return Math.min(MAX_THINK_MS, Math.round(scaled));
}

/** Brief pause between picking up a piece and placing it on its destination square. */
export function humanPickupMs(random: () => number = Math.random): number {
  const [min, max] = PICKUP_RANGE;
  return Math.round(min + (max - min) * random());
}

/** Classifies a dark chess turn so obvious flips feel brisk while captures and endgames pause naturally. */
export function assessDarkSituation(game: DarkGame, request: DarkRequest): ThinkSituation {
  if (game.history.length < 2) return 'opening';
  if (darkRequests(game.position).length <= 2) return 'forced';
  const faceUpCount = game.position.board.filter((cell) => cell !== null && cell !== 'hidden').length;
  const hiddenCount = game.position.hidden.length;
  const target = request.kind === 'move' ? game.position.board[request.to] : null;
  const isCapture = target !== null && target !== 'hidden';
  if (isCapture) return faceUpCount >= 6 || hiddenCount === 0 ? 'critical' : 'tactical';
  if (request.kind === 'move') return hiddenCount === 0 ? 'critical' : faceUpCount >= 6 ? 'tactical' : 'normal';
  return faceUpCount <= 2 ? 'simple' : faceUpCount >= 6 ? 'tactical' : 'normal';
}

/** Classifies a xiangqi turn so checks, captures, and late-game tactics pause like a human player. */
export function assessXiangqiSituation(game: Game, move: Move): ThinkSituation {
  if (legalMoves(game.position).length <= 2) return 'forced';
  if (game.history.at(-1)?.check === true) return 'critical';
  const isCapture = game.position.board[move.to] !== null;
  if (game.history.length < 4 && !isCapture) return 'opening';
  return isCapture || game.history.length >= 30 ? 'tactical' : 'normal';
}

export interface Opponent<Played, Choice> {
  readonly createComputer: () => Thinker<Played, Choice>;
  readonly level: Level;
  readonly levelName: string;
  /** The side the person plays. */
  readonly human: Side;
}

export interface ComputerPacingOptions<Choice, Played = unknown> {
  /** Classifies the chosen move's situation to vary thinking delay naturally. */
  readonly assessSituation?: (game: Played, choice: Choice) => ThinkSituation;
  /** Returns the origin square when a choice moves a face-up piece (null for flips). */
  readonly telegraphSquare?: (choice: Choice) => number | null;
  /** Called when the AI lifts a piece briefly before moving, and with null on completion. */
  readonly onTelegraph?: (square: number | null) => void;
  readonly random?: () => number;
}

interface Turned {
  readonly position: { readonly turn: Side };
  readonly history?: readonly unknown[];
  readonly result: object | null;
}

export interface ComputerHook<Choice> {
  readonly hasFailed: boolean;
  readonly hint: Choice | null;
  readonly isHinting: boolean;
  readonly requestHint: () => void;
}

/** Asks the computer for a move whenever it is its turn, and offers on-demand hints on the player's turn. */
export function useComputer<Played extends Turned, Choice>(
  opponent: Opponent<Played, Choice> | undefined,
  game: Played,
  onMove: (choice: Choice) => void,
  options?: ComputerPacingOptions<Choice, Played>,
): ComputerHook<Choice> {
  const [hasFailed, setHasFailed] = useState(false);
  const [hintState, setHintState] = useState<{ readonly ply: number; readonly choice: Choice } | null>(null);
  const [hintingPly, setHintingPly] = useState<number | null>(null);
  const computer = useRef<Thinker<Played, Choice> | null>(null);
  const isMountedRef = useRef(true);
  const ply = game.history?.length ?? 0;
  const plyRef = useRef(ply);
  const createComputer = opponent?.createComputer;
  const level = opponent?.level;
  const isItsTurn = opponent !== undefined && !game.result && game.position.turn !== opponent.human;
  const isHumanTurn = opponent !== undefined && !game.result && game.position.turn === opponent.human;
  const answer = useEffectEvent(onMove);
  const assess = useEffectEvent((currentGame: Played, choice: Choice): ThinkSituation =>
    options?.assessSituation
      ? options.assessSituation(currentGame, choice)
      : (currentGame.history?.length ?? 0) < 2 ? 'opening' : 'normal',
  );
  const getTelegraphSquare = useEffectEvent((choice: Choice) => options?.telegraphSquare?.(choice) ?? null);
  const emitTelegraph = useEffectEvent((square: number | null) => options?.onTelegraph?.(square));
  const nextRandom = useEffectEvent(() => (options?.random ?? Math.random)());
  const hasTelegraph = options?.onTelegraph !== undefined;

  useEffect(() => {
    plyRef.current = ply;
  }, [ply]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!createComputer) return;
    const created = createComputer();
    computer.current = created;
    return () => {
      created.close();
      if (computer.current === created) computer.current = null;
    };
  }, [createComputer]);

  useEffect(() => {
    if (!isItsTurn || !level || !computer.current) return;
    const startedAt = Date.now();
    let isCurrent = true;
    let thinkTimer: ReturnType<typeof setTimeout> | undefined;
    let pickupTimer: ReturnType<typeof setTimeout> | undefined;
    computer.current.choose(game, level).then(
      (choice) => {
        if (!isCurrent || !choice) return;
        const situation = assess(game, choice);
        const targetMs = humanThinkMs(level, situation, nextRandom);
        const remainingMs = Math.max(0, targetMs - (Date.now() - startedAt));
        thinkTimer = setTimeout(() => {
          if (!isCurrent) return;
          const from = hasTelegraph ? getTelegraphSquare(choice) : null;
          if (from === null) {
            answer(choice);
            return;
          }
          emitTelegraph(from);
          pickupTimer = setTimeout(() => {
            if (!isCurrent) return;
            emitTelegraph(null);
            answer(choice);
          }, humanPickupMs(nextRandom));
        }, remainingMs);
      },
      (error: unknown) => {
        console.error('The computer could not move', error);
        if (isCurrent) setHasFailed(true);
      },
    );
    return () => {
      isCurrent = false;
      clearTimeout(thinkTimer);
      clearTimeout(pickupTimer);
    };
  }, [isItsTurn, level, game, hasTelegraph]);

  const requestHint = () => {
    if (!isHumanTurn || !computer.current) return;
    const requestedPly = ply;
    setHintingPly(requestedPly);
    computer.current.choose(game, 'medium').then(
      (choice) => {
        if (!isMountedRef.current || plyRef.current !== requestedPly) return;
        setHintingPly(null);
        if (choice) setHintState({ ply: requestedPly, choice });
      },
      (error: unknown) => {
        console.error('Could not compute a hint', error);
        if (isMountedRef.current && plyRef.current === requestedPly) setHintingPly(null);
      },
    );
  };

  return {
    hasFailed,
    hint: hintState?.ply === ply ? hintState.choice : null,
    isHinting: hintingPly === ply,
    requestHint,
  };
}
