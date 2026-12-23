import { randomInt } from 'node:crypto';
import type { Variant } from '@xiangqi/protocol';
import {
  createDarkGame, createDeal, createGame, formatMove, parseDarkRequest, parseDeal, parseMove, playDark, playMove, recordDark,
  replayDark, replayGame, resolveDark, START_FEN, undoMoves, type DarkDeal, type DarkGame, type Game,
} from '@xiangqi/rules';

/**
 * The game in a room. `deal` says what lies face down in dark chess. It must never leave the server:
 * the game itself, and its record, hold only what has been turned up.
 */
export type Table =
  | { readonly variant: 'xiangqi'; readonly game: Game; readonly deal: null }
  | { readonly variant: 'dark'; readonly game: DarkGame; readonly deal: DarkDeal };

export const newTable = (variant: Variant): Table =>
  variant === 'dark'
    ? { variant, game: createDarkGame(), deal: createDeal((limit) => randomInt(limit)) }
    : { variant, game: createGame(), deal: null };

/** Plays what a client asked for, or returns null when the rules forbid it. */
export function playOn(table: Table, text: string): Table | null {
  if (table.variant === 'dark') {
    const request = parseDarkRequest(text);
    const outcome = request && playDark(table.game, resolveDark(request, table.deal));
    return outcome?.ok ? { variant: table.variant, game: outcome.game, deal: table.deal } : null;
  }
  const move = parseMove(text);
  const outcome = move && playMove(table.game, move);
  return outcome?.ok ? { variant: table.variant, game: outcome.game, deal: null } : null;
}

/** Dark chess cannot be taken back, since what has been seen stays known. */
export const takeBack = (table: Table, plies: number): Table =>
  table.variant === 'dark' ? table : { variant: table.variant, game: undoMoves(table.game, plies), deal: null };

/** The moves as everyone may see them. */
export const recordOf = (table: Table): string[] =>
  table.variant === 'dark' ? recordDark(table.game) : table.game.history.map((entry) => formatMove(entry.move));

export function restoreTable(variant: Variant, moves: readonly string[], deal: string | null): Table {
  if (variant === 'xiangqi') return { variant, game: replayGame(START_FEN, moves), deal: null };
  if (deal === null) throw new Error('A dark chess room without its deal');
  return { variant, game: replayDark(moves), deal: parseDeal(deal) };
}
