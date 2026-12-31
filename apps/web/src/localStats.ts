import type { Level } from '@xiangqi/ai';
import type { Variant } from '@xiangqi/protocol';
import { storage } from './storage.ts';

const STATS_KEY = 'xiangqi-local-stats';

export type LocalOutcome = 'win' | 'loss' | 'draw';

export interface LevelRecord {
  readonly wins: number;
  readonly losses: number;
  readonly draws: number;
}

export type LocalStats = Readonly<Record<Variant, Readonly<Record<Level, LevelRecord>>>>;

export interface StatsSummary extends LevelRecord {
  readonly total: number;
  readonly winRate: number;
}

const EMPTY_RECORD: LevelRecord = { wins: 0, losses: 0, draws: 0 };

const emptyByLevel = (): Record<Level, LevelRecord> => ({
  easy: { ...EMPTY_RECORD },
  medium: { ...EMPTY_RECORD },
  hard: { ...EMPTY_RECORD },
});

const emptyStats = (): LocalStats => ({
  xiangqi: emptyByLevel(),
  dark: emptyByLevel(),
});

const readCount = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;

function parseRecord(raw: unknown): LevelRecord {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_RECORD };
  const source = raw as Record<string, unknown>;
  return {
    wins: readCount(source.wins),
    losses: readCount(source.losses),
    draws: readCount(source.draws),
  };
}

function parseVariant(raw: unknown): Record<Level, LevelRecord> {
  if (!raw || typeof raw !== 'object') return emptyByLevel();
  const source = raw as Record<string, unknown>;
  return {
    easy: parseRecord(source.easy),
    medium: parseRecord(source.medium),
    hard: parseRecord(source.hard),
  };
}

/** Reads local AI match records from device storage, defaulting to zeros if missing or corrupt. */
export function readLocalStats(): LocalStats {
  const raw = storage.read(STATS_KEY);
  if (!raw) return emptyStats();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return emptyStats();
    const source = parsed as Record<string, unknown>;
    return {
      xiangqi: parseVariant(source.xiangqi),
      dark: parseVariant(source.dark),
    };
  } catch {
    return emptyStats();
  }
}

/** Records a finished local AI match outcome for the given variant and difficulty. */
export function recordLocalResult(variant: Variant, level: Level, outcome: LocalOutcome): LocalStats {
  const current = readLocalStats();
  const prev = current[variant][level];
  const nextRecord: LevelRecord = {
    wins: prev.wins + (outcome === 'win' ? 1 : 0),
    losses: prev.losses + (outcome === 'loss' ? 1 : 0),
    draws: prev.draws + (outcome === 'draw' ? 1 : 0),
  };
  const next: LocalStats = {
    ...current,
    [variant]: {
      ...current[variant],
      [level]: nextRecord,
    },
  };
  storage.write(STATS_KEY, JSON.stringify(next));
  return next;
}

/** Aggregates wins, losses, draws, total games, and integer win rate for a variant (or one level). */
export function summarizeVariantStats(stats: LocalStats, variant: Variant, level?: Level): StatsSummary {
  const records: readonly LevelRecord[] = level
    ? [stats[variant][level]]
    : [stats[variant].easy, stats[variant].medium, stats[variant].hard];
  const wins = records.reduce((sum, entry) => sum + entry.wins, 0);
  const losses = records.reduce((sum, entry) => sum + entry.losses, 0);
  const draws = records.reduce((sum, entry) => sum + entry.draws, 0);
  const total = wins + losses + draws;
  return {
    wins,
    losses,
    draws,
    total,
    winRate: total === 0 ? 0 : Math.round((wins / total) * 100),
  };
}
