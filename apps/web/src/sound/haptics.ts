export type HapticKind = 'select' | 'flip' | 'move' | 'capture' | 'end';

const PATTERNS: Readonly<Record<HapticKind, number | readonly number[]>> = {
  select: 8,
  flip: 12,
  move: 16,
  capture: [18, 28, 24],
  end: [20, 40, 20, 40, 35],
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
