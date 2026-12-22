import { isInCheck } from './moves.ts';
import { canStandOn, FILES, RANKS, SQUARES, squareAt } from './squares.ts';
import { opponentOf, type Piece, type PieceType, type Position, type Side } from './types.ts';

export const START_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';

const TYPE_BY_LETTER: Readonly<Record<string, PieceType>> = {
  k: 'king', a: 'advisor', b: 'elephant', n: 'horse', r: 'rook', c: 'cannon', p: 'pawn',
};
const LETTER_BY_TYPE: Readonly<Record<PieceType, string>> = {
  king: 'k', advisor: 'a', elephant: 'b', horse: 'n', rook: 'r', cannon: 'c', pawn: 'p',
};

const invalid = (detail: string): Error => new Error(`Invalid FEN: ${detail}`);

function parsePiece(letter: string): Piece {
  const type = TYPE_BY_LETTER[letter.toLowerCase()];
  if (!type) throw invalid(`unknown piece "${letter}"`);
  return { type, side: letter === letter.toUpperCase() ? 'red' : 'black' };
}

function parseRank(text: string): (Piece | null)[] {
  const squares = [...text].flatMap((char): (Piece | null)[] =>
    /[1-9]/.test(char) ? Array<null>(Number(char)).fill(null) : [parsePiece(char)],
  );
  if (squares.length !== FILES) throw invalid(`rank "${text}" does not have ${FILES} files`);
  return squares;
}

function parseCounter(text: string | undefined, fallback: number): number {
  if (text === undefined) return fallback;
  if (!/^\d{1,5}$/.test(text)) throw invalid(`bad counter "${text}"`);
  return Number(text);
}

function assertPlausible(board: readonly (Piece | null)[]): void {
  board.forEach((piece, square) => {
    if (piece && !canStandOn(piece.type, piece.side, square % FILES, Math.floor(square / FILES))) {
      throw invalid(`${piece.side} ${piece.type} on an impossible square`);
    }
  });
  for (const side of ['red', 'black'] satisfies Side[]) {
    const kings = board.filter((p) => p?.type === 'king' && p.side === side).length;
    if (kings !== 1) throw invalid(`${side} has ${kings} kings`);
  }
}

export function parseFen(fen: string): Position {
  const [placement = '', turn = 'w', , , halfmove, fullmove] = fen.trim().split(/\s+/);
  const ranks = placement.split('/');
  if (ranks.length !== RANKS) throw invalid(`expected ${RANKS} ranks`);
  if (!/^[wrb]$/.test(turn)) throw invalid(`bad side to move "${turn}"`);

  const board = ranks.map(parseRank).reverse().flat();
  assertPlausible(board);
  const position: Position = {
    board,
    turn: turn === 'b' ? 'black' : 'red',
    halfmoveClock: parseCounter(halfmove, 0),
    fullmoveNumber: parseCounter(fullmove, 1),
  };
  if (isInCheck(position, opponentOf(position.turn))) throw invalid('the side to move could capture the king');
  return position;
}

function formatRank(position: Position, rank: number): string {
  const letters = Array.from({ length: FILES }, (_, file) => {
    const piece = position.board[squareAt(file, rank)];
    if (!piece) return '1';
    const letter = LETTER_BY_TYPE[piece.type];
    return piece.side === 'red' ? letter.toUpperCase() : letter;
  });
  return letters.join('').replace(/1+/g, (run) => String(run.length));
}

/** Board and side to move only: two positions with equal keys count as repeated. */
export function positionKey(position: Position): string {
  const ranks = Array.from({ length: SQUARES / FILES }, (_, i) => formatRank(position, RANKS - 1 - i));
  return `${ranks.join('/')} ${position.turn === 'red' ? 'w' : 'b'}`;
}

export function formatFen(position: Position): string {
  return `${positionKey(position)} - - ${position.halfmoveClock} ${position.fullmoveNumber}`;
}
