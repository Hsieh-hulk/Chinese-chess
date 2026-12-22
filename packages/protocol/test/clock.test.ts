import { describe, expect, test } from 'vitest';
import { chargeTurn, newClock, readClock, turnAllowance, type TimeControl } from '../src/index.ts';

const control: TimeControl = { mainMs: 600_000, stepMs: 60_000, byoyomiMs: 30_000, periods: 3 };

describe('time control', () => {
  test('a normal move is charged to the main time', () => {
    expect(chargeTurn(newClock(control), control, 12_000)).toEqual({ mainLeft: 588_000, periodsLeft: 3 });
  });

  test('a turn may last the step limit plus every byoyomi period', () => {
    expect(turnAllowance(newClock(control), control)).toBe(150_000);
    expect(turnAllowance({ mainLeft: 20_000, periodsLeft: 1 }, control)).toBe(50_000);
    expect(turnAllowance({ mainLeft: 0, periodsLeft: 2 }, control)).toBe(60_000);
  });

  test('exceeding the step limit eats into byoyomi but not further into the main time', () => {
    expect(chargeTurn(newClock(control), control, 75_000)).toEqual({ mainLeft: 540_000, periodsLeft: 3 });
    expect(chargeTurn(newClock(control), control, 95_000)).toEqual({ mainLeft: 540_000, periodsLeft: 2 });
  });

  test('a move inside a byoyomi period keeps the period', () => {
    const clock = { mainLeft: 0, periodsLeft: 1 };
    expect(chargeTurn(clock, control, 29_999)).toEqual(clock);
  });

  test('reading a running clock names the phase and what is left of it', () => {
    const clock = newClock(control);
    expect(readClock(clock, control, 5_000)).toEqual({
      phase: 'main', mainLeft: 595_000, remainingMs: 55_000, periodsLeft: 3,
    });
    expect(readClock(clock, control, 100_000)).toEqual({
      phase: 'byoyomi', mainLeft: 540_000, remainingMs: 20_000, periodsLeft: 2,
    });
    expect(readClock(clock, control, 999_000)).toEqual({
      phase: 'byoyomi', mainLeft: 540_000, remainingMs: 0, periodsLeft: 0,
    });
  });

  test('a clock is never negative when time runs backwards', () => {
    expect(chargeTurn(newClock(control), control, -50)).toEqual(newClock(control));
  });
});
