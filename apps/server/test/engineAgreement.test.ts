import { createGame, formatMove, legalMoves, playMove, type Game } from '@xiangqi/rules';
import { expect, test } from 'vitest';
import { engineAgreement } from '../src/engineAgreement.ts';

/** A stand-in for the engine that always knows its move at once. */
const firstMove = (game: Game) => legalMoves(game.position)[0] ?? null;

/** Red always plays the engine's move, black only on every other turn. */
function playGame(plies: number): string[] {
  let game = createGame();
  for (let ply = 0; ply < plies; ply++) {
    const followsEngine = ply % 2 === 0 || ply % 4 === 1;
    const move = followsEngine ? firstMove(game)! : legalMoves(game.position).at(-1)!;
    const outcome = playMove(game, move);
    if (!outcome.ok || outcome.game.result) break;
    game = outcome.game;
  }
  return game.history.map((entry) => formatMove(entry.move));
}

test('counts how often a player and the engine agree', () => {
  const moves = playGame(36);
  expect(moves).toHaveLength(36);
  expect(engineAgreement(moves, 'red', firstMove)).toBe(1);
  expect(engineAgreement(moves, 'black', firstMove)).toBe(0.5);
});

test('a game that ended in the opening says nothing', () => {
  expect(engineAgreement(playGame(10), 'red', firstMove)).toBe(0);
});
