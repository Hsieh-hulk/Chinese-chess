import { fromOf, toOf, type SearchBoard } from './board.ts';
import { pieceValue } from './tables.ts';

const INFINITY = 1_000_000;
const MATE = 100_000;
/** Scores beyond this mean a forced win or loss. */
const MATE_BOUND = MATE - 1_000;
const MAX_PLY = 64;
const NODES_PER_TIME_CHECK = 256;
const TABLE_SIZE = 1 << 18;
const NULL_MOVE_REDUCTION = 2;

const EXACT = 1;
const AT_LEAST = 2;
const AT_MOST = 3;

class OutOfTime extends Error {}

export interface SearchLimits {
  readonly depth: number;
  readonly timeMs: number;
  /** Moves within this many points of the best get exact scores; the others only an upper bound. */
  readonly margin: number;
}

export interface ScoredMove {
  readonly move: number;
  readonly score: number;
}

/** Results of earlier searches, looked up by position. One entry per slot; newer ones win. */
class TranspositionTable {
  readonly #locks = new Int32Array(TABLE_SIZE);
  readonly #moves = new Int32Array(TABLE_SIZE);
  readonly #scores = new Int32Array(TABLE_SIZE);
  /** Depth * 4 + kind of bound; 0 is empty. */
  readonly #info = new Int16Array(TABLE_SIZE);

  slot(board: SearchBoard): number {
    const slot = board.key & (TABLE_SIZE - 1);
    return this.#info[slot] !== 0 && this.#locks[slot] === board.lock ? slot : -1;
  }

  move(slot: number): number {
    return slot < 0 ? 0 : this.#moves[slot]!;
  }

  /** The stored score if it settles this node, otherwise null. */
  cutoff(slot: number, depth: number, alpha: number, beta: number, ply: number): number | null {
    if (slot < 0 || this.#info[slot]! >> 2 < depth) return null;
    const bound = this.#info[slot]! & 3;
    const stored = this.#scores[slot]!;
    // Mates are stored as distance from the position, not from the root.
    const score = stored > MATE_BOUND ? stored - ply : stored < -MATE_BOUND ? stored + ply : stored;
    if (bound === EXACT || (bound === AT_LEAST && score >= beta) || (bound === AT_MOST && score <= alpha)) return score;
    return null;
  }

  store(board: SearchBoard, depth: number, bound: number, score: number, move: number, ply: number): void {
    const slot = board.key & (TABLE_SIZE - 1);
    this.#locks[slot] = board.lock;
    this.#moves[slot] = move;
    this.#scores[slot] = score > MATE_BOUND ? score + ply : score < -MATE_BOUND ? score - ply : score;
    this.#info[slot] = depth * 4 + bound;
  }
}

/** Alpha-beta search with iterative deepening. */
export class Searcher {
  readonly #board: SearchBoard;
  readonly #table = new TranspositionTable();
  readonly #killers = new Int32Array(MAX_PLY * 2);
  readonly #quietScores = new Int32Array(128 * 90);
  #deadline = Infinity;
  #nodes = 0;

  constructor(board: SearchBoard) {
    this.#board = board;
  }

  /** The given moves with their scores, best first, from the deepest search that was completed. */
  rank(moves: readonly number[], { depth, timeMs, margin }: SearchLimits): ScoredMove[] {
    let ranked: ScoredMove[] = moves.map((move) => ({ move, score: 0 }));
    const endTime = performance.now() + timeMs;
    // The first pass always finishes, so there is an answer however little time there is.
    for (let current = 1; current <= depth; current++) {
      this.#deadline = current === 1 ? Infinity : endTime;
      const next = this.#rankAtDepth(ranked, current, margin);
      if (!next) break;
      ranked = next;
      if (performance.now() >= endTime || Math.abs(ranked[0]?.score ?? 0) > MATE_BOUND) break;
    }
    return ranked;
  }

  #rankAtDepth(previous: readonly ScoredMove[], depth: number, margin: number): ScoredMove[] | null {
    const results: ScoredMove[] = [];
    let best = -INFINITY;
    let made = 0;
    try {
      for (const { move } of previous) {
        if (this.#deadline !== Infinity && performance.now() > this.#deadline) throw new OutOfTime();
        this.#board.make(move);
        made = 1;
        // Later moves mostly just have to be shown to fall short of the best so far.
        const floor = best === -INFINITY ? -INFINITY : best - margin;
        let score = best === -INFINITY ? INFINITY : -this.#search(depth - 1, -floor - 1, -floor, 1);
        if (score > floor) score = -this.#search(depth - 1, -INFINITY, -floor, 1);
        this.#board.unmake();
        made = 0;
        results.push({ move, score });
        best = Math.max(best, score);
      }
    } catch (error) {
      if (!(error instanceof OutOfTime)) throw error;
      if (made) this.#board.unmake();
      return null;
    }
    return results.sort((a, b) => b.score - a.score);
  }

  #countNode(): void {
    if (++this.#nodes % NODES_PER_TIME_CHECK === 0 && performance.now() > this.#deadline) throw new OutOfTime();
  }

  #search(depth: number, alpha: number, beta: number, ply: number): number {
    const board = this.#board;
    if (board.isRepeated()) return 0;
    const isInCheck = board.isInCheck();
    // Look one move further when in check, or the horizon would hide the threat.
    const left = isInCheck ? depth + 1 : depth;
    if (left <= 0 || ply >= MAX_PLY - 1) return this.#quiesce(alpha, beta, ply);
    this.#countNode();

    const slot = this.#table.slot(board);
    const known = this.#table.cutoff(slot, left, alpha, beta, ply);
    if (known !== null) return known;
    if (!isInCheck && this.#canSkipTurn(left, beta, ply)) return beta;

    let best = -INFINITY;
    let bestMove = 0;
    let bound = AT_MOST;
    let lowest = alpha;
    for (const move of this.#order(board.moves(false), this.#table.move(slot), ply)) {
      const isQuiet = board.pieceAt(toOf(move)) === 0;
      const score = this.#tryMove(move, left, lowest, beta, ply, best === -INFINITY);
      if (score === null) continue;
      if (score > best) {
        best = score;
        bestMove = move;
      }
      if (score > lowest) {
        lowest = score;
        bound = EXACT;
      }
      if (lowest >= beta) {
        bound = AT_LEAST;
        if (isQuiet) this.#rememberQuiet(move, left, ply);
        break;
      }
    }
    // Having no legal move loses, in check or not.
    if (best === -INFINITY) return -MATE + ply;
    this.#table.store(board, left, bound, best, bestMove, ply);
    return best;
  }

  /** Null when the move is illegal. */
  #tryMove(move: number, depth: number, alpha: number, beta: number, ply: number, isFirst: boolean): number | null {
    return this.#onBoard(() => this.#board.make(move), () => {
      if (this.#board.canCaptureKing()) return null;
      if (isFirst) return -this.#search(depth - 1, -beta, -alpha, ply + 1);
      const score = -this.#search(depth - 1, -alpha - 1, -alpha, ply + 1);
      return score > alpha && score < beta ? -this.#search(depth - 1, -beta, -alpha, ply + 1) : score;
    });
  }

  /** Takes the move back even when time runs out in the middle. */
  #onBoard<T>(make: () => void, look: () => T): T {
    make();
    try {
      return look();
    } finally {
      this.#board.unmake();
    }
  }

  /** If passing would still be good enough, a real move certainly is. */
  #canSkipTurn(depth: number, beta: number, ply: number): boolean {
    if (depth < 3 || beta > MATE_BOUND || this.#board.evaluate() < beta || !this.#board.hasMajorPiece()) return false;
    const score = this.#onBoard(
      () => this.#board.makeNull(),
      () => -this.#search(depth - 1 - NULL_MOVE_REDUCTION, -beta, -beta + 1, ply + 1),
    );
    return score >= beta;
  }

  /** Plays out captures, so that no position is judged in the middle of an exchange. */
  #quiesce(alpha: number, beta: number, ply: number): number {
    this.#countNode();
    const standing = this.#board.evaluate();
    if (standing >= beta || ply >= MAX_PLY - 1) return standing;
    let best = standing;
    for (const move of this.#order(this.#board.moves(true), 0, ply)) {
      const score = this.#onBoard(() => this.#board.make(move), () =>
        this.#board.canCaptureKing() ? null : -this.#quiesce(-beta, -Math.max(alpha, best), ply + 1),
      );
      if (score === null) continue;
      best = Math.max(best, score);
      if (best >= beta) break;
    }
    return best;
  }

  /** Likely good moves first: the remembered best, captures of the strongest by the weakest, killers. */
  #order(moves: number[], remembered: number, ply: number): number[] {
    const priority = (move: number): number => {
      if (move === remembered) return 1e9;
      const captured = this.#board.pieceAt(toOf(move));
      if (captured !== 0) return 1e8 + pieceValue(captured) * 16 - pieceValue(this.#board.pieceAt(fromOf(move)));
      if (move === this.#killers[ply * 2] || move === this.#killers[ply * 2 + 1]) return 1e7;
      return this.#quietScores[move]!;
    };
    const weights = new Map(moves.map((move) => [move, priority(move)]));
    return moves.sort((a, b) => weights.get(b)! - weights.get(a)!);
  }

  #rememberQuiet(move: number, depth: number, ply: number): void {
    if (this.#killers[ply * 2] !== move) {
      this.#killers[ply * 2 + 1] = this.#killers[ply * 2]!;
      this.#killers[ply * 2] = move;
    }
    this.#quietScores[move] = Math.min(1e6, this.#quietScores[move]! + depth * depth);
  }
}
