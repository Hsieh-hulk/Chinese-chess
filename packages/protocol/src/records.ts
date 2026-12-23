import type { Side } from '@xiangqi/rules';
import type { MatchResult } from './messages.ts';
import type { Variant } from './options.ts';

export interface ProfileView {
  readonly name: string;
  readonly rating: number;
  /** Ranked games only. */
  readonly wins: number;
  readonly losses: number;
  readonly draws: number;
  /** Whether this player can, or already did, connect a Google account. */
  readonly google: 'unavailable' | 'available' | 'linked';
}

export interface MatchPlayerView {
  readonly name: string;
  readonly rating: number;
  /** Null when the match did not count towards the ratings. */
  readonly change: number | null;
}

export interface MatchSummary {
  readonly id: string;
  readonly variant: Variant;
  readonly ranked: boolean;
  /** The side the reader played, or null for somebody else's match. */
  readonly you: Side | null;
  readonly red: MatchPlayerView;
  readonly black: MatchPlayerView;
  readonly result: MatchResult;
  readonly plies: number;
  readonly endedAt: number;
}

export interface MatchDetail extends MatchSummary {
  readonly moves: readonly string[];
}

export interface MatchPage {
  readonly matches: readonly MatchSummary[];
  /** Pass this to get the following page; null on the last one. */
  readonly next: number | null;
}
