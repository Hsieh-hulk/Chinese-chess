import { formatMove, parseMove, playMove, replayGame, type Game } from '@xiangqi/rules';

/** Brings a known game up to date with the server's record, replaying only what is new. */
export function syncGame(known: Game, moves: readonly string[]): Game {
  const isContinuation =
    known.history.length <= moves.length &&
    known.history.every((entry, i) => formatMove(entry.move) === moves[i]);
  if (!isContinuation) return replayGame(known.initialFen, moves);

  return moves.slice(known.history.length).reduce((game, text) => {
    const move = parseMove(text);
    const outcome = move && playMove(game, move);
    if (!outcome?.ok) throw new Error(`The server sent an unplayable move: ${text}`);
    return outcome.game;
  }, known);
}
