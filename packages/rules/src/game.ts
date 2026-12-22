import { chasedByMove } from './chase.ts';
import { formatFen, parseFen, positionKey, START_FEN } from './fen.ts';
import { applyMove, isInCheck, isLegalMove, legalMoves } from './moves.ts';
import { toChineseNotation } from './notation.ts';
import { judgeRepetition } from './repetition.ts';
import { parseMove } from './squares.ts';
import { opponentOf, type Move, type Piece, type PieceType, type Position, type Side } from './types.ts';

/** 60 full moves without a capture. */
export const MOVE_LIMIT_PLIES = 120;
const MAX_OCCURRENCES = 3;

const ATTACKERS: ReadonlySet<PieceType> = new Set(['rook', 'horse', 'cannon', 'pawn']);

export interface GameResult {
  /** Null for a draw. */
  readonly winner: Side | null;
  readonly reason:
    | 'checkmate'
    | 'stalemate'
    | 'perpetual-check'
    | 'perpetual-chase'
    | 'repetition'
    | 'move-limit'
    | 'insufficient-material';
}

export interface HistoryEntry {
  readonly side: Side;
  readonly move: Move;
  readonly notation: string;
  readonly captured: Piece | null;
  readonly check: boolean;
  /** Squares of enemy pieces newly threatened by this move. */
  readonly chased: readonly number[];
  /** Key of the position reached by this move. */
  readonly key: string;
}

export interface Game {
  readonly initialFen: string;
  readonly position: Position;
  readonly history: readonly HistoryEntry[];
  readonly result: GameResult | null;
}

export type MoveOutcome =
  | { readonly ok: true; readonly game: Game }
  | { readonly ok: false; readonly reason: 'illegal-move' | 'game-over' };

function repetitionResult(initialFen: string, history: readonly HistoryEntry[]): GameResult | null {
  const latest = history.at(-1);
  if (!latest) return null;
  const keys = [positionKey(parseFen(initialFen)), ...history.map((entry) => entry.key)];
  const occurrences = keys.filter((key) => key === latest.key).length;
  // keys[i] precedes history[i], so slicing from the first occurrence yields the whole cycle.
  return occurrences < MAX_OCCURRENCES ? null : judgeRepetition(history.slice(keys.indexOf(latest.key)));
}

function findResult(initialFen: string, position: Position, history: readonly HistoryEntry[]): GameResult | null {
  if (legalMoves(position).length === 0) {
    const reason = isInCheck(position, position.turn) ? 'checkmate' : 'stalemate';
    return { winner: opponentOf(position.turn), reason };
  }
  if (!position.board.some((piece) => piece && ATTACKERS.has(piece.type))) {
    return { winner: null, reason: 'insufficient-material' };
  }
  const repeated = repetitionResult(initialFen, history);
  if (repeated) return repeated;
  return position.halfmoveClock >= MOVE_LIMIT_PLIES ? { winner: null, reason: 'move-limit' } : null;
}

export function createGame(fen: string = START_FEN): Game {
  const position = parseFen(fen);
  return { initialFen: formatFen(position), position, history: [], result: findResult(fen, position, []) };
}

export function playMove(game: Game, move: Move): MoveOutcome {
  if (game.result) return { ok: false, reason: 'game-over' };
  const before = game.position;
  if (!isLegalMove(before, move)) return { ok: false, reason: 'illegal-move' };

  const position = applyMove(before, move);
  const entry: HistoryEntry = {
    side: before.turn,
    move: { from: move.from, to: move.to },
    notation: toChineseNotation(before, move),
    captured: before.board[move.to] ?? null,
    check: isInCheck(position, position.turn),
    chased: chasedByMove(before, move),
    key: positionKey(position),
  };
  const history = [...game.history, entry];
  return { ok: true, game: { ...game, position, history, result: findResult(game.initialFen, position, history) } };
}

/** Rebuilds a game from its record; throws when a move is malformed or illegal. */
export function replayGame(initialFen: string, moves: readonly string[]): Game {
  return moves.reduce((game, text) => {
    const move = parseMove(text);
    const outcome = move && playMove(game, move);
    if (!outcome?.ok) throw new Error(`Cannot replay move "${text}"`);
    return outcome.game;
  }, createGame(initialFen));
}

export function undoMoves(game: Game, count: number): Game {
  if (count <= 0 || game.history.length === 0) return game;
  const history = game.history.slice(0, Math.max(0, game.history.length - count));
  const position = history.reduce((before, entry) => applyMove(before, entry.move), parseFen(game.initialFen));
  // A game that went on past this point cannot have been over yet.
  return { ...game, position, history, result: null };
}

export const currentFen = (game: Game): string => formatFen(game.position);

/** Whether the side to move owns this square's piece and the game is still on. */
export const isPlayable = (game: Game, square: number): boolean =>
  !game.result && game.position.board[square]?.side === game.position.turn;
