/** Precomputed geometry of the 90 squares, numbered as in the rules package. */

export const KING = 1;
export const ADVISOR = 2;
export const ELEPHANT = 3;
export const HORSE = 4;
export const ROOK = 5;
export const CANNON = 6;
export const PAWN = 7;

const FILES = 9;
const RANKS = 10;
export const SQUARES = FILES * RANKS;

type Step = readonly [number, number];
const ORTHOGONAL: readonly Step[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAGONAL: readonly Step[] = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

const everySquare = <T>(build: (file: number, rank: number) => T): T[] =>
  Array.from({ length: SQUARES }, (_, square) => build(square % FILES, Math.floor(square / FILES)));

const at = (file: number, rank: number): number =>
  file >= 0 && file < FILES && rank >= 0 && rank < RANKS ? rank * FILES + file : -1;

const inPalace = (square: number, red: boolean): boolean => {
  const file = square % FILES;
  const rank = Math.floor(square / FILES);
  return file >= 3 && file <= 5 && (red ? rank <= 2 : rank >= 7);
};

/** Squares in each of the four straight directions, nearest first. */
export const RAYS: readonly (readonly (readonly number[])[])[] = everySquare((file, rank) =>
  ORTHOGONAL.map(([df, dr]) => {
    const squares: number[] = [];
    for (let i = 1; at(file + df * i, rank + dr * i) >= 0; i++) squares.push(at(file + df * i, rank + dr * i));
    return squares;
  }),
);

/** Flat pairs of target and blocking square. */
export const HORSE_MOVES: readonly (readonly number[])[] = everySquare((file, rank) =>
  ORTHOGONAL.flatMap(([df, dr]) =>
    DIAGONAL.filter(([sf, sr]) => sf * df + sr * dr === 1)
      .map(([sf, sr]) => [at(file + df + sf, rank + dr + sr), at(file + df, rank + dr)])
      .filter(([target]) => target! >= 0)
      .flat(),
  ),
);

/** Flat pairs of a square from which a horse attacks this one, and the horse's blocking square. */
export const HORSE_ATTACKERS: readonly (readonly number[])[] = everySquare((file, rank) => {
  const target = at(file, rank);
  return HORSE_MOVES.flatMap((moves, from) => {
    const found: number[] = [];
    for (let i = 0; i < moves.length; i += 2) if (moves[i] === target) found.push(from, moves[i + 1]!);
    return found;
  });
});

const forSides = (build: (red: boolean) => readonly (readonly number[])[]) => ({ red: build(true), black: build(false) });

export const ELEPHANT_MOVES = forSides((red) =>
  everySquare((file, rank) =>
    DIAGONAL.map(([df, dr]) => [at(file + df * 2, rank + dr * 2), at(file + df, rank + dr)])
      .filter(([target]) => target! >= 0 && (red ? target! < 45 : target! >= 45))
      .flat(),
  ),
);

const palaceMoves = (steps: readonly Step[]) =>
  forSides((red) =>
    everySquare((file, rank) => steps.map(([df, dr]) => at(file + df, rank + dr)).filter((s) => s >= 0 && inPalace(s, red))),
  );
export const ADVISOR_MOVES = palaceMoves(DIAGONAL);
export const KING_MOVES = palaceMoves(ORTHOGONAL);

export const PAWN_MOVES = forSides((red) =>
  everySquare((file, rank) => {
    const hasCrossed = red ? rank >= 5 : rank <= 4;
    const targets = [at(file, rank + (red ? 1 : -1)), ...(hasCrossed ? [at(file - 1, rank), at(file + 1, rank)] : [])];
    return targets.filter((s) => s >= 0);
  }),
);

/** Worth of each piece type in points; a pawn is worth more once it has crossed the river. */
const VALUES: readonly number[] = [0, 10_000, 200, 200, 420, 900, 450, 100];

function placementBonus(type: number, file: number, rank: number): number {
  const fromCentre = Math.abs(4 - file);
  switch (type) {
    case KING:
      return (rank === 0 ? 12 : rank === 1 ? 2 : -15) - fromCentre * 4;
    case ADVISOR:
      return rank === 1 ? 5 : 0;
    case ELEPHANT:
      return fromCentre === 0 ? 8 : fromCentre === 4 ? -8 : 0;
    case HORSE:
      return 24 - fromCentre * 6 + Math.min(rank, 7) * 6 - (rank === 0 ? 14 : 0) - (rank === 9 ? 20 : 0);
    case ROOK:
      return 12 - fromCentre * 2 + (rank >= 5 ? 10 : 0) + (rank >= 7 ? 6 : 0) - (rank === 0 && fromCentre === 4 ? 14 : 0);
    case CANNON:
      return 16 - fromCentre * 4 + (rank === 2 && fromCentre === 0 ? 14 : 0) + (rank === 9 ? 10 : 0);
    case PAWN:
      if (rank < 5) return rank === 4 ? 8 : 0;
      return rank === 9 ? 30 : 100 + (rank - 5) * 14 - fromCentre * 12;
    default:
      return 0;
  }
}

/** Value of a piece on a square, from its owner's point of view with the own back rank as rank 0. */
const PLACED: readonly Int32Array[] = VALUES.map((value, type) =>
  Int32Array.from({ length: SQUARES }, (_, s) => value + placementBonus(type, s % FILES, Math.floor(s / FILES))),
);

/** Points for red when positive. `piece` is positive for red and negative for black. */
export function pieceScore(piece: number, square: number): number {
  return piece > 0 ? PLACED[piece]![square]! : -PLACED[-piece]![SQUARES - 1 - square]!;
}

export const pieceValue = (piece: number): number => VALUES[piece > 0 ? piece : -piece]!;
