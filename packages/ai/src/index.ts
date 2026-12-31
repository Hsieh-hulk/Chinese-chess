import { legalMoves, parseFen, playMove, type Game, type Move } from '@xiangqi/rules';
import { packMove, SearchBoard, toOf, fromOf } from './board.ts';
import { Searcher, type ScoredMove, type SearchLimits } from './search.ts';

export const LEVELS = ['easy', 'medium', 'hard'] as const;
export type Level = (typeof LEVELS)[number];

/** Any move within the margin of the best may be played, in points where a pawn is 100. */
const STRENGTHS: Readonly<Record<Level, SearchLimits>> = {
  easy: { depth: 1, timeMs: 200, margin: 120 },
  medium: { depth: 3, timeMs: 800, margin: 25 },
  hard: { depth: 30, timeMs: 2_500, margin: 0 },
};

export interface ChooseOptions {
  /** Returns numbers from 0 up to 1. */
  readonly random?: () => number;
  /** Overrides the thinking time of the level. */
  readonly timeMs?: number;
}

/** The board with the whole game played on it, so that the search recognises repetitions. */
function setUp(game: Game): SearchBoard {
  const board = new SearchBoard(parseFen(game.initialFen));
  for (const { move } of game.history) board.make(packMove(move.from, move.to));
  return board;
}

/** Moves that do not lose at once, by perpetual check or chase for example, unless all of them do. */
function playableMoves(game: Game): Move[] {
  const moves = legalMoves(game.position);
  if (game.history.length < 7) return moves;
  const safe = moves.filter((move) => {
    const outcome = playMove(game, move);
    const winner = outcome.ok ? outcome.game.result?.winner : null;
    return !winner || winner === game.position.turn;
  });
  return safe.length > 0 ? safe : moves;
}

function pick(ranked: readonly ScoredMove[], margin: number, random: () => number): number {
  const best = ranked[0]!;
  const candidates = ranked.filter((candidate) => candidate === best || best.score - candidate.score < margin);
  return candidates[Math.floor(random() * candidates.length)]!.move;
}

/** The computer's move, or null when the game is over. */
export function chooseMove(game: Game, level: Level, options: ChooseOptions = {}): Move | null {
  if (game.result) return null;
  const startedAt = performance.now();
  const { depth, timeMs, margin } = STRENGTHS[level];
  const moves = playableMoves(game).map(({ from, to }) => packMove(from, to));
  const remaining = Math.max(10, (options.timeMs ?? timeMs) - (performance.now() - startedAt));
  const ranked = new Searcher(setUp(game)).rank(moves, { depth, timeMs: remaining, margin });
  const move = pick(ranked, margin, options.random ?? Math.random);
  return { from: fromOf(move), to: toOf(move) };
}

export { chooseDarkRequest, shouldAcceptDarkDraw } from './dark.ts';
