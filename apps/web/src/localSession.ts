import type { Level } from '@xiangqi/ai';
import {
  formatDeal, parseDeal, replayDark, replayGame, type DarkDeal, type DarkGame, type Game, type Side,
} from '@xiangqi/rules';
import { storage } from './storage.ts';
import { TURN_SECONDS } from './turnTimer.ts';

export type XiangqiSessionKey = 'xiangqi-local' | 'xiangqi-computer';
export type DarkSessionKey = 'dark-local' | 'dark-computer';
export type SessionKey = XiangqiSessionKey | DarkSessionKey;

const STORAGE_KEYS: Readonly<Record<SessionKey, string>> = {
  'xiangqi-local': 'xiangqi-session-local',
  'xiangqi-computer': 'xiangqi-session-computer',
  'dark-local': 'dark-session-local',
  'dark-computer': 'dark-session-computer',
};

const isSide = (value: unknown): value is Side => value === 'red' || value === 'black';
const isLevel = (value: unknown): value is Level => value === 'easy' || value === 'medium' || value === 'hard';
const isValidTurnSeconds = (value: unknown): value is number =>
  value === 0 || value === 20 || value === 45;
const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

export interface SavedXiangqiSessionInput {
  readonly initialFen: string;
  readonly moves: readonly string[];
  readonly human?: Side | undefined;
  readonly level?: Level | undefined;
  readonly turnSeconds: number;
}

export interface LoadedXiangqiSession {
  readonly game: Game;
  readonly human?: Side | undefined;
  readonly level?: Level | undefined;
  readonly turnSeconds: number;
}

export interface SavedDarkSessionInput {
  readonly deal: DarkDeal;
  readonly moves: readonly string[];
  readonly human?: Side | undefined;
  readonly level?: Level | undefined;
  readonly turnSeconds: number;
}

export interface LoadedDarkSession {
  readonly game: DarkGame;
  readonly deal: DarkDeal;
  readonly human?: Side | undefined;
  readonly level?: Level | undefined;
  readonly turnSeconds: number;
}

/** Removes any saved session for the given local mode. */
export function clearSession(key: SessionKey): void {
  storage.write(STORAGE_KEYS[key], null);
}

/** Saves an ongoing local Xiangqi game. */
export function saveXiangqiSession(key: XiangqiSessionKey, session: SavedXiangqiSessionInput): void {
  if (session.moves.length === 0) {
    clearSession(key);
    return;
  }
  storage.write(STORAGE_KEYS[key], JSON.stringify(session));
}

/** Loads and validates an ongoing local Xiangqi game; clears invalid or finished data. */
export function loadXiangqiSession(key: XiangqiSessionKey): LoadedXiangqiSession | null {
  const raw = storage.read(STORAGE_KEYS[key]);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      clearSession(key);
      return null;
    }
    const source = parsed as Record<string, unknown>;
    if (typeof source.initialFen !== 'string' || !isStringArray(source.moves) || source.moves.length === 0) {
      clearSession(key);
      return null;
    }
    if (source.human !== undefined && !isSide(source.human)) {
      clearSession(key);
      return null;
    }
    if (source.level !== undefined && !isLevel(source.level)) {
      clearSession(key);
      return null;
    }
    const game = replayGame(source.initialFen, source.moves);
    if (game.result !== null) {
      clearSession(key);
      return null;
    }
    return {
      game,
      human: source.human,
      level: source.level,
      turnSeconds: isValidTurnSeconds(source.turnSeconds) ? source.turnSeconds : TURN_SECONDS,
    };
  } catch {
    clearSession(key);
    return null;
  }
}

/** Saves an ongoing local dark chess game. */
export function saveDarkSession(key: DarkSessionKey, session: SavedDarkSessionInput): void {
  if (session.moves.length === 0) {
    clearSession(key);
    return;
  }
  storage.write(
    STORAGE_KEYS[key],
    JSON.stringify({
      deal: formatDeal(session.deal),
      moves: session.moves,
      human: session.human,
      level: session.level,
      turnSeconds: session.turnSeconds,
    }),
  );
}

/** Loads and validates an ongoing local dark chess game; clears invalid or finished data. */
export function loadDarkSession(key: DarkSessionKey): LoadedDarkSession | null {
  const raw = storage.read(STORAGE_KEYS[key]);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      clearSession(key);
      return null;
    }
    const source = parsed as Record<string, unknown>;
    if (typeof source.deal !== 'string' || !isStringArray(source.moves) || source.moves.length === 0) {
      clearSession(key);
      return null;
    }
    if (source.human !== undefined && !isSide(source.human)) {
      clearSession(key);
      return null;
    }
    if (source.level !== undefined && !isLevel(source.level)) {
      clearSession(key);
      return null;
    }
    const deal = parseDeal(source.deal);
    const game = replayDark(source.moves);
    if (game.result !== null) {
      clearSession(key);
      return null;
    }
    return {
      game,
      deal,
      human: source.human,
      level: source.level,
      turnSeconds: isValidTurnSeconds(source.turnSeconds) ? source.turnSeconds : TURN_SECONDS,
    };
  } catch {
    clearSession(key);
    return null;
  }
}
