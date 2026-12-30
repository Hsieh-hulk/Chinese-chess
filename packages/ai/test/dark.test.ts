import {
  createDarkGame, createDeal, darkRequests, formatDarkRequest, playDark, replayDark, resolveDark, type DarkGame, type DarkPosition, type Piece,
} from '@xiangqi/rules';
import { describe, expect, test } from 'vitest';
import { chooseDarkRequest, LEVELS, shouldAcceptDarkDraw, type Level } from '../src/index.ts';

const LETTERS = { k: 'king', a: 'advisor', b: 'elephant', n: 'horse', r: 'rook', c: 'cannon', p: 'pawn' } as const;
const piece = (letter: string): Piece => ({
  type: LETTERS[letter.toLowerCase() as keyof typeof LETTERS], side: letter === letter.toUpperCase() ? 'red' : 'black',
});

/** Rows from rank 3 down to rank 0; red is to move. */
function game(rows: string, hidden = '', change: Partial<DarkPosition> = {}): DarkGame {
  const board = rows.trim().split(/\s+/).reverse().join('').split('')
    .map((char) => (char === '.' ? null : char === '?' ? 'hidden' as const : piece(char)));
  return createDarkGame({ board, hidden: [...hidden].map(piece), turn: 'red', firstColor: 'red', idlePlies: 0, ...change });
}

/** Repeatable numbers from 0 up to 1. */
function createRandom(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 16_807) % 2_147_483_647) / 2_147_483_647;
}

const choose = (state: DarkGame, level: Level = 'hard') => {
  const request = chooseDarkRequest(state, level, { random: createRandom(5), timeMs: 200 });
  return request && formatDarkRequest(request);
};

describe('dark chess computer', () => {
  test('opens with a flip', () => {
    expect(choose(createDarkGame())).toMatch(/^[a-h][0-3]$/);
  });

  test.each(LEVELS)('%s takes a piece that costs nothing', (level) => {
    expect(choose(game('........ p....... .Rn..... .......p'), level)).toBe('b1c1');
  });

  test('takes with a cannon over a face-down piece', () => {
    expect(choose(game('........ ........ C.?..k.. .......p', 'p'))).toBe('a1f1');
  });

  test('moves the king away from a pawn', () => {
    const choice = choose(game('.......R ........ Kp...... ...n....'));
    expect(['a1a0', 'a1a2']).toContain(choice);
  });

  test('does not take a guarded piece of little worth with a better one', () => {
    expect(choose(game('........ ........ .Ank.... .....R..'))).not.toBe('b1c1');
  });

  test('answers nothing once the game is over', () => {
    const over = playDark(game('........ ........ .Rn..... ........'), { kind: 'move', from: 9, to: 10 });
    expect(over.ok && choose(over.game)).toBeNull();
  });

  test('avoids playing into a threefold repetition draw when winning', () => {
    const start = game('......p. ........ ........ ..R.....');
    const nearDraw = replayDark(['c0b0', 'g3h3', 'b0a0', 'h3g3', 'a0b0', 'g3h3', 'b0a0', 'h3g3'], start);
    expect(nearDraw.result).toBeNull();
    expect(choose(nearDraw, 'hard')).not.toBe('a0b0');
  });

  test('decides draw offers from public position and material', () => {
    expect(shouldAcceptDarkDraw(createDarkGame(), 'black', 'medium')).toBe(false);
    expect(shouldAcceptDarkDraw(game('k....... ........ ........ K.......', 'aAbBrRnNcCpP'), 'red', 'medium')).toBe(false);
    expect(shouldAcceptDarkDraw(game('kr...... ........ ........ P.......'), 'red', 'hard')).toBe(true);
    expect(shouldAcceptDarkDraw(game('r....... ........ ........ R.......', 'aA', { idlePlies: 12 }), 'red', 'medium')).toBe(true);
    expect(shouldAcceptDarkDraw(game('p....... ........ ........ K.......'), 'red', 'hard')).toBe(true);
    expect(shouldAcceptDarkDraw(game('p....... ........ ........ C.......'), 'red', 'hard')).toBe(true);
    expect(shouldAcceptDarkDraw(game('p....... ........ ........ KR......'), 'red', 'hard')).toBe(false);
  });

  test('plays whole games by the rules, and the stronger level does better', () => {
    let score = 0;
    for (let round = 0; round < 8; round++) {
      const random = createRandom(round + 11);
      const deal = createDeal((limit) => Math.floor(random() * limit));
      const strong = round % 2 === 0 ? 'red' : 'black';
      let state = createDarkGame();
      while (!state.result) {
        const level = state.position.turn === strong ? 'medium' : 'easy';
        const request = chooseDarkRequest(state, level, { random, timeMs: 15 })!;
        expect(darkRequests(state.position)).toContainEqual(request);
        const outcome = playDark(state, resolveDark(request, deal));
        if (!outcome.ok) throw new Error(outcome.reason);
        state = outcome.game;
      }
      score += state.result.winner === null ? 0 : state.result.winner === strong ? 1 : -1;
    }
    expect(score).toBeGreaterThan(0);
  }, 60_000);
});
