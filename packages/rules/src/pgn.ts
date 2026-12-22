import { START_FEN } from './fen.ts';
import { formatMove } from './squares.ts';
import type { Game } from './game.ts';
import type { Move, Side } from './types.ts';

export interface PgnHeaders {
  readonly red: string;
  readonly black: string;
  readonly date: Date;
  /** Null for a draw, undefined for a game without a result. */
  readonly winner: Side | null | undefined;
}

const RESULTS = { red: '1-0', black: '0-1' } as const;

function resultOf(winner: Side | null | undefined): string {
  if (winner === undefined) return '*';
  return winner ? RESULTS[winner] : '1/2-1/2';
}

const tag = (name: string, value: string): string => `[${name} "${value.replace(/[\\"]/g, '\\$&')}"]`;

function iccs(move: Move): string {
  const text = formatMove(move).toUpperCase();
  return `${text.slice(0, 2)}-${text.slice(2)}`;
}

/** Portable game notation as read by common xiangqi programs, with ICCS moves. */
export function toPgn(game: Game, { red, black, date, winner }: PgnHeaders): string {
  const result = resultOf(winner);
  const moves = game.history.map((entry) => iccs(entry.move));
  const cells = game.history[0]?.side === 'black' ? ['...', ...moves] : moves;
  const rounds = Array.from(
    { length: Math.ceil(cells.length / 2) },
    (_, i) => `${i + 1}. ${cells.slice(i * 2, i * 2 + 2).join(' ')}`,
  );
  return [
    tag('Game', 'Chinese Chess'),
    tag('Event', '?'),
    tag('Date', date.toISOString().slice(0, 10).replaceAll('-', '.')),
    tag('Red', red),
    tag('Black', black),
    tag('Result', result),
    tag('Format', 'ICCS'),
    ...(game.initialFen === START_FEN ? [] : [tag('FEN', game.initialFen)]),
    '',
    ...rounds,
    result,
    '',
  ].join('\n');
}
