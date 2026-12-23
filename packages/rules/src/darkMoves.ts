import { opponentOf, type Piece, type PieceType, type Side } from './types.ts';

export const DARK_FILES = 8;
export const DARK_RANKS = 4;
export const DARK_SQUARES = DARK_FILES * DARK_RANKS;

const FILE_NAMES = 'abcdefgh';

/** `hidden` is a face-down piece, about which the position knows nothing more. */
export type DarkCell = Piece | 'hidden' | null;

/** What both players can see. It never holds the identity of a face-down piece. */
export interface DarkPosition {
  /** 32 squares, indexed by `rank * 8 + file`. */
  readonly board: readonly DarkCell[];
  /** Pieces that are still face down somewhere, in no telling order. */
  readonly hidden: readonly Piece[];
  /** The seat to move: `red` is whoever began, whatever colour that player turned out to have. */
  readonly turn: Side;
  /** Colour of the player who began, decided by the first flip. */
  readonly firstColor: Side | null;
  /** Plies since the last flip or capture. */
  readonly idlePlies: number;
}

/** What a player asks for. A flip names only the square, since the player cannot know the piece. */
export type DarkRequest =
  | { readonly kind: 'flip'; readonly square: number }
  | { readonly kind: 'move'; readonly from: number; readonly to: number };

/** Colour of the pieces a seat plays, or null before the first flip. */
export function colorOf({ firstColor }: Pick<DarkPosition, 'firstColor'>, seat: Side): Side | null {
  if (!firstColor) return null;
  return seat === 'red' ? firstColor : opponentOf(firstColor);
}

const RANKING: Readonly<Record<PieceType, number>> = {
  king: 7, advisor: 6, elephant: 5, rook: 4, horse: 3, cannon: 2, pawn: 1,
};

/** Whether the ranks allow taking an adjacent piece. Cannons take by jumping instead. */
export function outranks(attacker: PieceType, target: PieceType): boolean {
  if (attacker === 'cannon') return false;
  if (attacker === 'pawn' && target === 'king') return true;
  if (attacker === 'king' && target === 'pawn') return false;
  return RANKING[attacker] >= RANKING[target];
}

/** For each square, the squares in each of the four directions, nearest first. */
export const DARK_RAYS: readonly (readonly (readonly number[])[])[] = Array.from({ length: DARK_SQUARES }, (_, square) => {
  const file = square % DARK_FILES;
  const rank = Math.floor(square / DARK_FILES);
  return [
    Array.from({ length: rank }, (_, i) => square - (i + 1) * DARK_FILES),
    Array.from({ length: file }, (_, i) => square - (i + 1)),
    Array.from({ length: DARK_FILES - 1 - file }, (_, i) => square + (i + 1)),
    Array.from({ length: DARK_RANKS - 1 - rank }, (_, i) => square + (i + 1) * DARK_FILES),
  ];
});

const isEnemy = (cell: DarkCell | undefined, side: Side): cell is Piece =>
  cell != null && cell !== 'hidden' && cell.side !== side;

/** The square a cannon can take along a ray: the first piece behind exactly one other. */
function cannonTarget(board: DarkPosition['board'], ray: readonly number[], side: Side): number[] {
  const target = ray.filter((square) => board[square] !== null)[1];
  return target !== undefined && isEnemy(board[target], side) ? [target] : [];
}

function targetsFrom(board: DarkPosition['board'], from: number, { side, type }: Piece): number[] {
  return DARK_RAYS[from]!.flatMap((ray) => {
    const next = ray[0];
    if (next === undefined) return [];
    const cell = board[next];
    const canStep = cell === null || (isEnemy(cell, side) && outranks(type, cell.type));
    return [...(canStep ? [next] : []), ...(type === 'cannon' ? cannonTarget(board, ray, side) : [])];
  });
}

/** Everything the player to move may do: flips first, then moves. */
export function darkRequests(position: DarkPosition): DarkRequest[] {
  const { board, turn } = position;
  const color = colorOf(position, turn);
  const flips = board.flatMap((cell, square) => (cell === 'hidden' ? [{ kind: 'flip', square } as const] : []));
  const moves = board.flatMap((cell, from) =>
    cell && cell !== 'hidden' && cell.side === color
      ? targetsFrom(board, from, cell).map((to) => ({ kind: 'move', from, to }) as const)
      : [],
  );
  return [...flips, ...moves];
}

export const formatDarkSquare = (square: number): string =>
  `${FILE_NAMES[square % DARK_FILES]}${Math.floor(square / DARK_FILES)}`;

const readSquare = (text: string): number => Number(text.charAt(1)) * DARK_FILES + FILE_NAMES.indexOf(text.charAt(0));

/** `b1` turns up a piece, `b1c1` moves one. */
export const formatDarkRequest = (request: DarkRequest): string =>
  request.kind === 'flip'
    ? formatDarkSquare(request.square)
    : formatDarkSquare(request.from) + formatDarkSquare(request.to);

export function parseDarkRequest(text: string): DarkRequest | null {
  if (/^[a-h][0-3]$/.test(text)) return { kind: 'flip', square: readSquare(text) };
  if (!/^[a-h][0-3][a-h][0-3]$/.test(text)) return null;
  const [from, to] = [readSquare(text.slice(0, 2)), readSquare(text.slice(2))];
  return from === to ? null : { kind: 'move', from, to };
}
