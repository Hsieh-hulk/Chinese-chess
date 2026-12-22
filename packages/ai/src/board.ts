import { type PieceType, type Position } from '@xiangqi/rules';
import {
  ADVISOR, ADVISOR_MOVES, CANNON, ELEPHANT, ELEPHANT_MOVES, HORSE, HORSE_ATTACKERS, HORSE_MOVES, KING, KING_MOVES,
  PAWN, PAWN_MOVES, pieceScore, RAYS, ROOK, SQUARES,
} from './tables.ts';

const CODES: Readonly<Record<PieceType, number>> = {
  king: KING, advisor: ADVISOR, elephant: ELEPHANT, horse: HORSE, rook: ROOK, cannon: CANNON, pawn: PAWN,
};

/** A move packed into one number: from * 128 + to. */
export const packMove = (from: number, to: number): number => from * 128 + to;
export const fromOf = (move: number): number => move >> 7;
export const toOf = (move: number): number => move & 127;

const PIECE_KINDS = 15;

/** Zobrist numbers from a fixed seed, so that searches can be repeated exactly. */
function createKeys(seed: number): Int32Array {
  let state = seed;
  return Int32Array.from({ length: PIECE_KINDS * SQUARES + 1 }, () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state;
  });
}
const KEYS = createKeys(0x2545f491);
const LOCKS = createKeys(0x1b873593);
const TURN = PIECE_KINDS * SQUARES;

/**
 * A mutable board for searching. The rules package stays the judge of what is legal; this one
 * exists because a search visits hundreds of thousands of positions a second.
 */
export class SearchBoard {
  readonly #squares = new Int8Array(SQUARES);
  readonly #history: { move: number; captured: number; key: number; lock: number; score: number }[] = [];
  #isRed: boolean;
  #score = 0;
  key = 0;
  lock = 0;

  constructor(position: Position) {
    this.#isRed = position.turn === 'red';
    position.board.forEach((piece, square) => {
      if (piece) this.#place(piece.side === 'red' ? CODES[piece.type] : -CODES[piece.type], square);
    });
    if (!this.#isRed) this.#toggle(TURN);
  }

  pieceAt(square: number): number {
    return this.#squares[square]!;
  }

  /** Material and placement, from the point of view of the side to move. */
  evaluate(): number {
    return this.#isRed ? this.#score : -this.#score;
  }

  /** Whether the side to move has anything left beyond its defenders and pawns. */
  hasMajorPiece(): boolean {
    const sign = this.#isRed ? 1 : -1;
    return this.#squares.some((piece) => piece * sign >= HORSE && piece * sign <= CANNON);
  }

  make(move: number): void {
    const from = fromOf(move);
    const to = toOf(move);
    const piece = this.#squares[from]!;
    const captured = this.#squares[to]!;
    this.#history.push({ move, captured, key: this.key, lock: this.lock, score: this.#score });
    if (captured) this.#remove(captured, to);
    this.#remove(piece, from);
    this.#place(piece, to);
    this.#passTurn();
  }

  unmake(): void {
    const last = this.#history.pop();
    if (!last) throw new Error('There is no move to take back');
    if (last.move !== 0) {
      this.#squares[fromOf(last.move)] = this.#squares[toOf(last.move)]!;
      this.#squares[toOf(last.move)] = last.captured;
    }
    this.#isRed = !this.#isRed;
    this.key = last.key;
    this.lock = last.lock;
    this.#score = last.score;
  }

  /** Lets the opponent move twice; taken back with `unmake`. */
  makeNull(): void {
    this.#history.push({ move: 0, captured: 0, key: this.key, lock: this.lock, score: this.#score });
    this.#passTurn();
  }

  /** How often the current position has occurred before within the moves made on this board. */
  isRepeated(): boolean {
    for (let i = this.#history.length - 2; i >= 0; i -= 2) {
      const past = this.#history[i]!;
      if (past.key === this.key && past.lock === this.lock) return true;
      if (past.captured !== 0 || this.#history[i + 1]!.captured !== 0) return false;
    }
    return false;
  }

  /** True when the previous move left its own king open to capture, which makes it illegal. */
  canCaptureKing(): boolean {
    return this.#isKingAttacked(!this.#isRed);
  }

  isInCheck(): boolean {
    return this.#isKingAttacked(this.#isRed);
  }

  /** Moves by pattern alone; the caller tests `canCaptureKing` after making one. */
  moves(capturesOnly: boolean): number[] {
    const found: number[] = [];
    const isRed = this.#isRed;
    const add = (from: number, to: number) => {
      const target = this.#squares[to]!;
      if (target === 0 ? !capturesOnly : target > 0 !== isRed) found.push(packMove(from, to));
    };
    for (let from = 0; from < SQUARES; from++) {
      const piece = this.#squares[from]!;
      if (piece !== 0 && piece > 0 === isRed) this.#addMoves(from, isRed ? piece : -piece, add);
    }
    return found;
  }

  #addMoves(from: number, type: number, add: (from: number, to: number) => void): void {
    const side = this.#isRed ? 'red' : 'black';
    switch (type) {
      case ROOK:
      case CANNON:
        for (const ray of RAYS[from]!) this.#addLine(from, ray, type === CANNON, add);
        return;
      case HORSE:
        return this.#addUnblocked(from, HORSE_MOVES[from]!, add);
      case ELEPHANT:
        return this.#addUnblocked(from, ELEPHANT_MOVES[side][from]!, add);
      case ADVISOR:
        for (const to of ADVISOR_MOVES[side][from]!) add(from, to);
        return;
      case KING:
        for (const to of KING_MOVES[side][from]!) add(from, to);
        return;
      default:
        for (const to of PAWN_MOVES[side][from]!) add(from, to);
    }
  }

  #addLine(from: number, ray: readonly number[], isCannon: boolean, add: (from: number, to: number) => void): void {
    let i = 0;
    for (; i < ray.length && this.#squares[ray[i]!] === 0; i++) add(from, ray[i]!);
    if (isCannon) for (i++; i < ray.length && this.#squares[ray[i]!] === 0; i++);
    if (i < ray.length) add(from, ray[i]!);
  }

  #addUnblocked(from: number, pairs: readonly number[], add: (from: number, to: number) => void): void {
    for (let i = 0; i < pairs.length; i += 2) if (this.#squares[pairs[i + 1]!] === 0) add(from, pairs[i]!);
  }

  #isKingAttacked(isRedKing: boolean): boolean {
    const enemy = isRedKing ? -1 : 1;
    const king = this.#squares.indexOf(-enemy * KING);
    if (king < 0) return true;
    for (const ray of RAYS[king]!) if (this.#isAttackedAlong(ray, enemy)) return true;
    const horses = HORSE_ATTACKERS[king]!;
    for (let i = 0; i < horses.length; i += 2) {
      if (this.#squares[horses[i]!] === enemy * HORSE && this.#squares[horses[i + 1]!] === 0) return true;
    }
    // An enemy pawn attacks from in front of the king or from beside it.
    const front = isRedKing ? king + 9 : king - 9;
    const file = king % 9;
    const pawn = enemy * PAWN;
    return (
      this.#squares[front] === pawn ||
      (file > 0 && this.#squares[king - 1] === pawn) ||
      (file < 8 && this.#squares[king + 1] === pawn)
    );
  }

  #isAttackedAlong(ray: readonly number[], enemy: number): boolean {
    let hasScreen = false;
    for (const square of ray) {
      const piece = this.#squares[square]!;
      if (piece === 0) continue;
      if (hasScreen) return piece === enemy * CANNON;
      // Kings are never on one rank, so meeting one here means they face each other.
      if (piece === enemy * ROOK || piece === enemy * KING) return true;
      hasScreen = true;
    }
    return false;
  }

  #place(piece: number, square: number): void {
    this.#squares[square] = piece;
    this.#score += pieceScore(piece, square);
    this.#toggle((piece + 7) * SQUARES + square);
  }

  #remove(piece: number, square: number): void {
    this.#squares[square] = 0;
    this.#score -= pieceScore(piece, square);
    this.#toggle((piece + 7) * SQUARES + square);
  }

  #passTurn(): void {
    this.#isRed = !this.#isRed;
    this.#toggle(TURN);
  }

  #toggle(index: number): void {
    this.key ^= KEYS[index]!;
    this.lock ^= LOCKS[index]!;
  }
}
