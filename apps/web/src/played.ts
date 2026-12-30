import type { MatchResult, Variant } from '@xiangqi/protocol';
import {
  colorOf, createDarkGame, createGame, DARK_IDLE_LIMIT_PLIES, DARK_REPETITION_LIMIT, darkRepetitionCount,
  parseDarkRequest, parseMove, playDark, playMove, recordDark, replayDark, undoMoves, type DarkGame, type Game, type Side,
} from '@xiangqi/rules';
import { resultHeadline, SEAT_NAMES, SIDE_NAMES } from './labels.ts';
import { syncGame } from './online/syncGame.ts';

/** A game of either kind, known from its public record. */
export type Played =
  | { readonly variant: 'xiangqi'; readonly game: Game }
  | { readonly variant: 'dark'; readonly game: DarkGame };

export const GAME_NAMES: Readonly<Record<Variant, string>> = { xiangqi: '象棋', dark: '暗棋' };

export const newPlayed = (variant: Variant): Played =>
  variant === 'dark' ? { variant, game: createDarkGame() } : { variant, game: createGame() };

/** Brings a dark chess game up to date, playing only what is new. */
function syncDark(known: DarkGame, moves: readonly string[]): DarkGame {
  const isContinuation = recordDark(known).every((text, i) => text === moves[i]);
  return isContinuation ? replayDark(moves.slice(known.history.length), known) : replayDark(moves);
}

/** The game the server describes, starting from what is known already. Throws if it cannot be followed. */
export function syncPlayed(known: Played | null, { variant, moves }: { variant: Variant; moves: readonly string[] }): Played {
  const from = known?.variant === variant ? known : newPlayed(variant);
  return from.variant === 'dark'
    ? { variant: 'dark', game: syncDark(from.game, moves) }
    : { variant: 'xiangqi', game: syncGame(from.game, moves) };
}

/** Shows a move before the server has confirmed it. What a flip turns up has to be waited for. */
export function anticipate(played: Played, text: string): Played {
  if (played.variant === 'dark') {
    const request = parseDarkRequest(text);
    const outcome = request?.kind === 'move' ? playDark(played.game, request) : null;
    return outcome?.ok ? { variant: 'dark', game: outcome.game } : played;
  }
  const move = parseMove(text);
  const outcome = move && playMove(played.game, move);
  return outcome?.ok ? { variant: 'xiangqi', game: outcome.game } : played;
}

/** The game as it stood after so many moves. */
export function rewind(played: Played, step: number): Played {
  if (played.variant === 'dark') return { variant: 'dark', game: replayDark(recordDark(played.game).slice(0, step)) };
  return { variant: 'xiangqi', game: undoMoves(played.game, played.game.history.length - step) };
}

/** Colour of the pieces a seat plays; null in dark chess until the first flip. */
export const colorIn = (played: Played, seat: Side): Side | null =>
  played.variant === 'dark' ? colorOf(played.game.position, seat) : seat;

export function seatName(played: Played, seat: Side): string {
  const color = colorIn(played, seat);
  return color ? SIDE_NAMES[color] : SEAT_NAMES[seat];
}

export const headlineOf = (played: Played, result: MatchResult): string =>
  played.variant === 'dark' && result.winner ? `${seatName(played, result.winner)}獲勝` : resultHeadline(result);

export const isInCheck = (played: Played): boolean =>
  played.variant === 'xiangqi' && played.game.history.at(-1)?.check === true;

/** The latest move in words, for those who cannot see the board. */
export function latestMove({ game }: Played): string | null {
  const latest: { side: Side; color?: Side; notation: string } | undefined = game.history.at(-1);
  return latest ? `${SIDE_NAMES[latest.color ?? latest.side]}${latest.notation}。` : null;
}

/** Warn once an idle-move draw is this many plies away. */
const IDLE_WARNING_PLIES = 10;

/** What dark chess players keep an eye on; null for other games. */
export function darkNote(played: Played): string | null {
  if (played.variant !== 'dark' || played.game.result) return null;
  const { hidden, idlePlies } = played.game.position;
  const facedown = hidden.length > 0 ? `還有 ${hidden.length} 枚沒翻開` : '棋子全部翻開了';
  const parts = [facedown];
  if (idlePlies > 0) {
    const left = DARK_IDLE_LIMIT_PLIES - idlePlies;
    parts.push(
      left <= IDLE_WARNING_PLIES
        ? `空步 ${idlePlies}/${DARK_IDLE_LIMIT_PLIES}（再 ${left} 步和局）`
        : `空步 ${idlePlies}/${DARK_IDLE_LIMIT_PLIES}`,
    );
  }
  const repeats = darkRepetitionCount(played.game);
  if (repeats >= 2) parts.push(`重複 ${repeats}/${DARK_REPETITION_LIMIT}`);
  return parts.join(' · ');
}

/** Whether a dark chess game is approaching an automatic idle-limit or repetition draw. */
export function isDarkDrawNear(played: Played): boolean {
  if (played.variant !== 'dark' || played.game.result) return false;
  return DARK_IDLE_LIMIT_PLIES - played.game.position.idlePlies <= IDLE_WARNING_PLIES || darkRepetitionCount(played.game) >= 2;
}
