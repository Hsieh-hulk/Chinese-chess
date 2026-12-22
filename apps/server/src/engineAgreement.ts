import { formatMove, replayGame, START_FEN, undoMoves, type Game, type Move, type Side } from '@xiangqi/rules';

/** Moves per player that are skipped, since openings are common knowledge. */
const OPENING_PLIES = 20;

/** Share of a player's moves after the opening that the engine would have played too. */
export function engineAgreement(
  moves: readonly string[], side: Side, choose: (game: Game) => Move | null,
): number {
  const game = replayGame(START_FEN, moves);
  const first = OPENING_PLIES + (side === 'red' ? 0 : 1);
  let agreed = 0;
  let total = 0;
  for (let ply = first; ply < moves.length; ply += 2) {
    const before = undoMoves(game, moves.length - ply);
    const choice = choose(before);
    total += 1;
    if (choice && formatMove(choice) === moves[ply]) agreed += 1;
  }
  return total === 0 ? 0 : agreed / total;
}
