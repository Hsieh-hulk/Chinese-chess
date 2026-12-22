export interface TimeControl {
  /** Total thinking time per player. */
  readonly mainMs: number;
  /** Most main time a single move may use. */
  readonly stepMs: number;
  /** Length of one byoyomi period; a move played inside a period keeps it. */
  readonly byoyomiMs: number;
  readonly periods: number;
}

export interface Clock {
  readonly mainLeft: number;
  readonly periodsLeft: number;
}

export interface ClockReading extends Clock {
  readonly phase: 'main' | 'byoyomi';
  /** Time left in the current step or byoyomi period. */
  readonly remainingMs: number;
}

export const newClock = (control: TimeControl): Clock => ({
  mainLeft: control.mainMs,
  periodsLeft: control.periods,
});

const mainAllowance = (clock: Clock, control: TimeControl): number => Math.min(clock.mainLeft, control.stepMs);

/** Longest the current turn may last before the game is lost on time. */
export const turnAllowance = (clock: Clock, control: TimeControl): number =>
  mainAllowance(clock, control) + clock.periodsLeft * control.byoyomiMs;

/** How a clock stands after its owner has been thinking for `elapsedMs`. */
export function readClock(clock: Clock, control: TimeControl, elapsedMs: number): ClockReading {
  const elapsed = Math.max(0, elapsedMs);
  const allowance = mainAllowance(clock, control);
  if (elapsed < allowance) {
    return {
      phase: 'main',
      mainLeft: clock.mainLeft - elapsed,
      periodsLeft: clock.periodsLeft,
      remainingMs: allowance - elapsed,
    };
  }
  const overrun = elapsed - allowance;
  const periodsLeft = Math.max(0, clock.periodsLeft - Math.floor(overrun / control.byoyomiMs));
  return {
    phase: 'byoyomi',
    mainLeft: clock.mainLeft - allowance,
    periodsLeft,
    remainingMs: periodsLeft === 0 ? 0 : control.byoyomiMs - (overrun % control.byoyomiMs),
  };
}

/** The clock to keep once a move has been played. */
export function chargeTurn(clock: Clock, control: TimeControl, elapsedMs: number): Clock {
  const { mainLeft, periodsLeft } = readClock(clock, control, elapsedMs);
  return { mainLeft, periodsLeft };
}
