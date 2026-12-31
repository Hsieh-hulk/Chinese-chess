import type { Cue } from './cues.ts';

export type HapticKind = Cue;

const PATTERNS: Readonly<Record<HapticKind, number | readonly number[]>> = {
  select: 8,
  flip: 12,
  move: 16,
  capture: [18, 28, 24],
  check: [22, 28, 22],
  end: [20, 40, 20, 40, 35],
  win: [18, 35, 18, 35, 42],
  lose: [35, 45, 50],
  draw: [16, 30, 16],
  tick: 6,
};

/** Best-effort tactile vibration on supported mobile devices (no-op on iOS Safari / desktop). */
export function triggerHaptic(kind: HapticKind): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(PATTERNS[kind] as number | number[]);
  } catch {
    // Ignore browsers that reject vibration outside an active gesture.
  }
}
