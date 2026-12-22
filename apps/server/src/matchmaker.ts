import type { Contender, Player } from './match.ts';

const SWEEP_MS = 1_000;
const BASE_RANGE = 100;
const RANGE_PER_SECOND = 10;

interface Entry {
  readonly player: Player;
  readonly rating: number;
  readonly joinedAt: number;
}

/** Rating distance accepted after waiting this long. */
export const searchRange = (waitedMs: number): number => BASE_RANGE + Math.floor(waitedMs / 1000) * RANGE_PER_SECOND;

/** Pairs waiting players by rating, accepting a wider gap the longer either has waited. */
export class Matchmaker {
  readonly #entries = new Map<string, Entry>();
  readonly #onPair: (first: Contender, second: Contender) => void;
  readonly #sweeper = setInterval(() => this.#sweep(), SWEEP_MS);

  constructor(onPair: (first: Contender, second: Contender) => void) {
    this.#onPair = onPair;
  }

  add(player: Player, rating: number): void {
    if (this.#entries.has(player.playerId)) return;
    const entry = { player, rating, joinedAt: Date.now() };
    this.#entries.set(player.playerId, entry);
    this.#tryPair(entry);
  }

  remove(playerId: string): void {
    this.#entries.delete(playerId);
  }

  close(): void {
    clearInterval(this.#sweeper);
    this.#entries.clear();
  }

  /** Longest waiting first, since a Map keeps the order of insertion. */
  #sweep(): void {
    for (const entry of [...this.#entries.values()]) {
      if (this.#entries.has(entry.player.playerId)) this.#tryPair(entry);
    }
  }

  #tryPair(entry: Entry): void {
    const now = Date.now();
    const gap = (other: Entry) => Math.abs(other.rating - entry.rating);
    const longestWait = (other: Entry) => now - Math.min(other.joinedAt, entry.joinedAt);
    const [closest] = [...this.#entries.values()]
      .filter((other) => other !== entry && gap(other) <= searchRange(longestWait(other)))
      .sort((a, b) => gap(a) - gap(b));
    if (!closest) return;
    this.remove(entry.player.playerId);
    this.remove(closest.player.playerId);
    this.#onPair(entry, closest);
  }
}
