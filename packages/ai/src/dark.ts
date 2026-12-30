import {
  colorOf, DARK_RAYS, darkRequests, outranks, playDark, type DarkGame, type DarkRequest, type Piece, type PieceType, type Side,
} from '@xiangqi/rules';
import type { ChooseOptions, Level } from './index.ts';

const EMPTY = 0;
const HIDDEN = 99;
/** Red pieces are positive and black ones negative; the index is the piece's code. */
const TYPES: readonly (PieceType | null)[] = [null, 'pawn', 'cannon', 'horse', 'rook', 'elephant', 'advisor', 'king'];
const WORTH = [0, 20, 180, 25, 45, 90, 270, 600];

const WIN = 100_000;
/** Pull towards pieces that can be taken, so that a won game makes progress. */
const PURSUIT = 0.3;
const FARTHEST = 10;
/** Keeps the computer from shuffling back and forth between equal moves. */
const REVERSAL_PENALTY = 4;
const CAPTURE_PLIES = 6;
const CLOCK_INTERVAL = 512;

interface Strength {
  readonly depth: number;
  readonly timeMs: number;
  /** Any choice this close to the best may be played. */
  readonly margin: number;
  /** Whether to follow exchanges to their end. */
  readonly seesExchanges: boolean;
}

const STRENGTHS: Readonly<Record<Level, Strength>> = {
  easy: { depth: 1, timeMs: 200, margin: 20, seesExchanges: false },
  medium: { depth: 2, timeMs: 350, margin: 6, seesExchanges: true },
  hard: { depth: 12, timeMs: 750, margin: 0, seesExchanges: true },
};

const TAKES = TYPES.map((attacker) => TYPES.map((target) => attacker !== null && target !== null && outranks(attacker, target)));

const signOf = (side: Side): number => (side === 'red' ? 1 : -1);
const codeOf = ({ side, type }: Piece): number => TYPES.indexOf(type) * signOf(side);

const distance = (a: number, b: number): number => Math.abs((a & 7) - (b & 7)) + Math.abs((a >> 3) - (b >> 3));

class OutOfTime extends Error {}

/** Searches what can be seen. Face-down pieces are only known as the set that is still missing. */
class DarkSearcher {
  readonly #board: Int8Array;
  readonly #pool = new Map<number, number>();
  readonly #seesExchanges: boolean;
  readonly #deadline: number;
  /** Pieces left per colour, face down or not: red first. */
  readonly #left = [0, 0];
  #hidden: number;
  #nodes = 0;
  #isTimed = false;

  constructor(game: DarkGame, { seesExchanges }: Strength, timeMs: number) {
    const { board, hidden } = game.position;
    this.#board = Int8Array.from(board, (cell) => (cell === null ? EMPTY : cell === 'hidden' ? HIDDEN : codeOf(cell)));
    this.#hidden = hidden.length;
    for (const code of hidden.map(codeOf)) this.#pool.set(code, (this.#pool.get(code) ?? 0) + 1);
    for (const code of [...this.#board, ...hidden.map(codeOf)]) {
      if (code !== EMPTY && code !== HIDDEN) this.#left[code > 0 ? 0 : 1]! += 1;
    }
    this.#seesExchanges = seesExchanges;
    this.#deadline = performance.now() + timeMs;
  }

  /** The first round always finishes, so that there is an answer. */
  score(request: DarkRequest, sign: number, depth: number, floor: number): number {
    this.#isTimed = depth > 1;
    if (request.kind === 'flip') return this.#scoreFlip(request.square, sign, depth);
    return this.#scoreMove(request.from, request.to, sign, depth, floor, WIN, 1);
  }

  /** The average over everything that could turn up. */
  #scoreFlip(square: number, sign: number, depth: number): number {
    const total = this.#hidden;
    let sum = 0;
    this.#hidden -= 1;
    try {
      for (const [code, count] of this.#pool) {
        this.#board[square] = code;
        sum -= count * this.#search(-sign, depth - 1, -WIN, WIN, 1);
      }
    } finally {
      this.#board[square] = HIDDEN;
      this.#hidden += 1;
    }
    return sum / total;
  }

  #scoreMove(from: number, to: number, sign: number, depth: number, alpha: number, beta: number, ply: number): number {
    const board = this.#board;
    const [mover, taken] = [board[from]!, board[to]!];
    const enemy = sign > 0 ? 1 : 0;
    board[to] = mover;
    board[from] = EMPTY;
    if (taken !== EMPTY) this.#left[enemy]! -= 1;
    try {
      return this.#left[enemy] === 0 ? WIN - ply : -this.#search(-sign, depth - 1, -beta, -alpha, ply + 1);
    } finally {
      board[from] = mover;
      board[to] = taken;
      if (taken !== EMPTY) this.#left[enemy]! += 1;
    }
  }

  #search(sign: number, depth: number, alpha: number, beta: number, ply: number): number {
    this.#nodes += 1;
    if (this.#isTimed && this.#nodes % CLOCK_INTERVAL === 0 && performance.now() > this.#deadline) throw new OutOfTime();
    const capturesOnly = depth <= 0;
    let best = -WIN + ply;
    if (capturesOnly) {
      best = this.#evaluate(sign);
      if (!this.#seesExchanges || depth <= -CAPTURE_PLIES) return best;
    } else if (this.#hidden > 0) {
      // Turning up some piece elsewhere is always possible, and roughly the same as passing.
      best = -this.#search(-sign, depth - 1, -beta, -alpha, ply + 1);
    }
    for (const move of this.#moves(sign, capturesOnly)) {
      if (best >= beta) return best;
      best = Math.max(best, this.#scoreMove(move >> 5, move & 31, sign, depth, Math.max(alpha, best), beta, ply));
    }
    return best;
  }

  /** Captures first, the most valuable ahead. */
  #moves(sign: number, capturesOnly: boolean): number[] {
    const board = this.#board;
    const captures: number[] = [];
    const steps: number[] = [];
    for (let from = 0; from < board.length; from++) {
      const mover = board[from]! * sign;
      if (mover <= 0 || board[from] === HIDDEN) continue;
      for (const ray of DARK_RAYS[from]!) {
        const next = ray[0];
        if (next === undefined) continue;
        const cell = board[next]!;
        if (cell === EMPTY) {
          if (!capturesOnly) steps.push((from << 5) | next);
        } else if (cell !== HIDDEN && cell * sign < 0 && TAKES[mover]![Math.abs(cell)]) captures.push((from << 5) | next);
        if (TYPES[mover] === 'cannon') this.#addJump(from, ray, sign, captures);
      }
    }
    const worth = (move: number) => WORTH[Math.abs(board[move & 31]!)]!;
    return [...captures.sort((a, b) => worth(b) - worth(a)), ...steps];
  }

  #addJump(from: number, ray: readonly number[], sign: number, captures: number[]): void {
    let passed = 0;
    for (const square of ray) {
      const cell = this.#board[square]!;
      if (cell === EMPTY) continue;
      passed += 1;
      if (passed < 2) continue;
      if (cell !== HIDDEN && cell * sign < 0) captures.push((from << 5) | square);
      return;
    }
  }

  #evaluate(sign: number): number {
    const board = this.#board;
    const mine: number[] = [];
    const theirs: number[] = [];
    let score = 0;
    for (let square = 0; square < board.length; square++) {
      const code = board[square]!;
      if (code === EMPTY || code === HIDDEN) continue;
      const isMine = code * sign > 0;
      (isMine ? mine : theirs).push(square);
      score += isMine ? WORTH[Math.abs(code)]! : -WORTH[Math.abs(code)]!;
    }
    return score + PURSUIT * (this.#pursuit(mine, theirs) - this.#pursuit(theirs, mine));
  }

  /** How close hunters are to what they can take. */
  #pursuit(hunters: readonly number[], prey: readonly number[]): number {
    const typeAt = (square: number) => Math.abs(this.#board[square]!);
    return prey.reduce((sum, target) => {
      const able = hunters.filter((hunter) => TAKES[typeAt(hunter)]![typeAt(target)]);
      return sum + able.reduce((most, hunter) => Math.max(most, FARTHEST - distance(hunter, target)), 0);
    }, 0);
  }
}

/** Whether this only takes back the player's own previous move. */
function isReversal(game: DarkGame, request: DarkRequest): boolean {
  const last = game.history.at(-2)?.action;
  return request.kind === 'move' && last?.kind === 'move' && last.from === request.to && last.to === request.from;
}

interface Scored {
  readonly request: DarkRequest;
  readonly score: number;
}

/** Scores every choice one ply deeper each round, for as long as there is time. */
function rank(game: DarkGame, requests: readonly DarkRequest[], sign: number, strength: Strength, timeMs: number): Scored[] {
  const searcher = new DarkSearcher(game, strength, timeMs);
  let ranked: Scored[] = requests.map((request) => ({ request, score: 0 }));
  for (let depth = 1; depth <= strength.depth; depth++) {
    try {
      let best = -WIN;
      const scored = ranked.map(({ request }) => {
        if (request.kind === 'move') {
          const outcome = playDark(game, request);
          if (outcome.ok && outcome.game.result?.winner === null) {
            best = Math.max(best, 0);
            return { request, score: 0 };
          }
        }
        const penalty = isReversal(game, request) ? REVERSAL_PENALTY : 0;
        const floor = Math.max(-WIN, best - strength.margin - 1);
        const score = searcher.score(request, sign, depth, floor) - penalty;
        best = Math.max(best, score);
        return { request, score };
      });
      ranked = scored.sort((a, b) => b.score - a.score);
    } catch (error) {
      if (error instanceof OutOfTime) return ranked;
      throw error;
    }
  }
  return ranked;
}

/**
 * The computer's choice in dark chess, or null when the game is over. It is given only what both
 * players can see, so it cannot know what lies face down.
 */
export function chooseDarkRequest(game: DarkGame, level: Level, options: ChooseOptions = {}): DarkRequest | null {
  if (game.result) return null;
  const random = options.random ?? Math.random;
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
  const requests = darkRequests(game.position);
  const color = colorOf(game.position, game.position.turn);
  // Before the first flip every square is as good as any other.
  if (!color) return pick(requests);
  const strength = STRENGTHS[level];
  const ranked = rank(game, requests, signOf(color), strength, options.timeMs ?? strength.timeMs);
  return pick(ranked.filter(({ score }) => ranked[0]!.score - score <= strength.margin)).request;
}

const DRAW_LOSING_CUTOFF: Readonly<Record<Level, number>> = { easy: -40, medium: -80, hard: -120 };
const DRAW_EVEN_CUTOFF: Readonly<Record<Level, number>> = { easy: 40, medium: 20, hard: 0 };

function canAnyCapture(board: DarkGame['position']['board'], aiColor: Side): boolean {
  const mine: Piece[] = [];
  const theirs: Piece[] = [];
  for (const cell of board) {
    if (!cell || cell === 'hidden') continue;
    (cell.side === aiColor ? mine : theirs).push(cell);
  }
  const total = mine.length + theirs.length;
  return mine.some((a) => theirs.some((d) => (a.type === 'cannon' && total >= 3) || outranks(a.type, d.type)));
}

/**
 * Decides whether the computer accepts a draw offer in dark chess using only public position data.
 */
export function shouldAcceptDarkDraw(game: DarkGame, aiSeat: Side, level: Level): boolean {
  if (game.result !== null) return false;
  const aiColor = colorOf(game.position, aiSeat);
  if (!aiColor) return false;
  if (game.position.hidden.length === 0 && !canAnyCapture(game.position.board, aiColor)) return true;

  let aiWorth = 0;
  let humanWorth = 0;
  for (const cell of [...game.position.board, ...game.position.hidden]) {
    if (!cell || cell === 'hidden') continue;
    const worth = WORTH[TYPES.indexOf(cell.type)]!;
    if (cell.side === aiColor) aiWorth += worth;
    else humanWorth += worth;
  }
  const materialDiff = aiWorth - humanWorth;
  if (materialDiff <= DRAW_LOSING_CUTOFF[level]) return true;
  if ((game.position.idlePlies >= 12 || game.position.hidden.length <= 8) && materialDiff <= DRAW_EVEN_CUTOFF[level]) {
    return true;
  }
  return game.position.idlePlies >= 24 && materialDiff <= 150;
}
