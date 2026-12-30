import { DARK_SET, isSamePiece, parsePieceLetter, pieceLetter, type DarkDeal } from './darkDeal.ts';
import {
  colorOf, DARK_SQUARES, darkRequests, formatDarkRequest, formatDarkSquare, parseDarkRequest, type DarkPosition, type DarkRequest,
} from './darkMoves.ts';
import { pieceName } from './notation.ts';
import { opponentOf, type Piece, type Side } from './types.ts';

/** Without a flip or a capture for this long, the game is a draw. */
export const DARK_IDLE_LIMIT_PLIES = 40;
/** Reaching the same board state and side to move this many times is a draw. */
export const DARK_REPETITION_LIMIT = 3;

/** A request together with what it brought to light. */
export type DarkAction = Extract<DarkRequest, { kind: 'move' }> | (Extract<DarkRequest, { kind: 'flip' }> & { readonly piece: Piece });

export interface DarkResult {
  /** The winning seat, or null for a draw. */
  readonly winner: Side | null;
  readonly reason: 'all-captured' | 'stalemate' | 'idle-limit' | 'repetition';
}

export interface DarkHistoryEntry {
  /** The seat that moved. */
  readonly side: Side;
  /** The colour that seat plays. */
  readonly color: Side;
  readonly action: DarkAction;
  readonly notation: string;
  readonly captured: Piece | null;
  /** Board and side-to-move key reached by this action. */
  readonly key: string;
}

/** A game as both players see it. */
export interface DarkGame {
  readonly position: DarkPosition;
  readonly history: readonly DarkHistoryEntry[];
  readonly result: DarkResult | null;
  /** Starting position key, used to count repetitions including the initial state. */
  readonly initialKey?: string;
}

export type DarkOutcome =
  | { readonly ok: true; readonly game: DarkGame }
  | { readonly ok: false; readonly reason: 'illegal-move' | 'game-over' };

const START: DarkPosition = {
  board: Array.from({ length: DARK_SQUARES }, () => 'hidden' as const),
  hidden: DARK_SET,
  turn: 'red',
  firstColor: null,
  idlePlies: 0,
};

/** Serialises visible pieces, hidden slots, and side to move for repetition detection. */
export const darkPositionKey = (position: DarkPosition): string =>
  `${position.board.map((cell) => (cell === null ? '.' : cell === 'hidden' ? '?' : pieceLetter(cell))).join('')}:${position.turn}`;

/** Number of times the current board state and side to move have occurred in this game. */
export function darkRepetitionCount(game: Pick<DarkGame, 'position' | 'history' | 'initialKey'>): number {
  if (game.history.length === 0 || game.position.idlePlies === 0) return 1;
  const current = darkPositionKey(game.position);
  let count = game.initialKey === current ? 1 : 0;
  for (const entry of game.history) {
    if (entry.key === current) count += 1;
  }
  return Math.max(1, count);
}

export const createDarkGame = (position: DarkPosition = START): DarkGame => ({
  position,
  history: [],
  result: null,
  initialKey: darkPositionKey(position),
});

function hasPiecesLeft({ board, hidden }: DarkPosition, color: Side): boolean {
  return [...board, ...hidden].some((cell) => cell && cell !== 'hidden' && cell.side === color);
}

/** Judges the position from the view of the seat that is now to move. */
function findResult(position: DarkPosition, repetitions: number): DarkResult | null {
  const { turn, idlePlies } = position;
  const color = colorOf(position, turn);
  if (color && !hasPiecesLeft(position, color)) return { winner: opponentOf(turn), reason: 'all-captured' };
  if (darkRequests(position).length === 0) return { winner: opponentOf(turn), reason: 'stalemate' };
  if (repetitions >= DARK_REPETITION_LIMIT) return { winner: null, reason: 'repetition' };
  return idlePlies >= DARK_IDLE_LIMIT_PLIES ? { winner: null, reason: 'idle-limit' } : null;
}

function withoutOne(pieces: readonly Piece[], piece: Piece): Piece[] {
  const index = pieces.findIndex((other) => isSamePiece(other, piece));
  return pieces.filter((_, i) => i !== index);
}

function isLegal(position: DarkPosition, action: DarkAction): boolean {
  if (action.kind === 'flip' && !position.hidden.some((piece) => isSamePiece(piece, action.piece))) return false;
  const text = formatDarkRequest(action);
  return darkRequests(position).some((request) => formatDarkRequest(request) === text);
}

const pieceAt = ({ board }: DarkPosition, square: number): Piece | null => {
  const cell = board[square];
  return cell && cell !== 'hidden' ? cell : null;
};

function describe(position: DarkPosition, action: DarkAction): string {
  if (action.kind === 'flip') return `${formatDarkSquare(action.square)} 翻出${pieceName(action.piece)}`;
  const target = pieceAt(position, action.to);
  const mover = `${pieceName(pieceAt(position, action.from)!)} ${formatDarkSquare(action.from)}`;
  return `${mover} ${target ? `吃${pieceName(target)}` : '到'} ${formatDarkSquare(action.to)}`;
}

function applyAction(position: DarkPosition, action: DarkAction): DarkPosition {
  const turn = opponentOf(position.turn);
  if (action.kind === 'flip') {
    return {
      board: position.board.with(action.square, action.piece),
      hidden: withoutOne(position.hidden, action.piece),
      turn,
      // The first flip is always made by the player who begins.
      firstColor: position.firstColor ?? action.piece.side,
      idlePlies: 0,
    };
  }
  const isCapture = pieceAt(position, action.to) !== null;
  const board = position.board.with(action.to, position.board[action.from]!).with(action.from, null);
  return { ...position, board, turn, idlePlies: isCapture ? 0 : position.idlePlies + 1 };
}

export function playDark(game: DarkGame, action: DarkAction): DarkOutcome {
  if (game.result) return { ok: false, reason: 'game-over' };
  const before = game.position;
  if (!isLegal(before, action)) return { ok: false, reason: 'illegal-move' };

  const position = applyAction(before, action);
  const initialKey = game.initialKey ?? (game.history.length === 0 ? darkPositionKey(before) : undefined);
  const entry: DarkHistoryEntry = {
    side: before.turn,
    color: colorOf(position, before.turn)!,
    action,
    notation: describe(before, action),
    captured: action.kind === 'move' ? pieceAt(before, action.to) : null,
    key: darkPositionKey(position),
  };
  const next = {
    position,
    history: [...game.history, entry],
    ...(initialKey === undefined ? {} : { initialKey }),
  };
  return { ok: true, game: { ...next, result: findResult(position, darkRepetitionCount(next)) } };
}

/** Looks up what a flip turns up. Only the holder of the deal can do this. */
export const resolveDark = (request: DarkRequest, deal: DarkDeal): DarkAction =>
  request.kind === 'move' ? request : { ...request, piece: deal[request.square]! };

/** `b1=K` for a flip and `b1c1` for a move, so that a record reveals exactly what has been seen. */
export const formatDarkAction = (action: DarkAction): string =>
  action.kind === 'flip' ? `${formatDarkRequest(action)}=${pieceLetter(action.piece)}` : formatDarkRequest(action);

function parseDarkAction(text: string): DarkAction | null {
  const [requested = '', letter] = text.split('=');
  const request = parseDarkRequest(requested);
  if (request?.kind === 'move') return letter === undefined ? request : null;
  const piece = letter === undefined ? null : parsePieceLetter(letter);
  return request && piece && { ...request, piece };
}

export const recordDark = (game: DarkGame): string[] => game.history.map((entry) => formatDarkAction(entry.action));

/** Plays a record from the start, or on from a known game; throws when it is malformed or illegal. */
export function replayDark(records: readonly string[], from: DarkGame = createDarkGame()): DarkGame {
  return records.reduce((game, text) => {
    const action = parseDarkAction(text);
    const outcome = action && playDark(game, action);
    if (!outcome?.ok) throw new Error(`Cannot replay "${text}"`);
    return outcome.game;
  }, from);
}
