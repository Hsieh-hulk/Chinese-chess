import { describe, expect, test } from 'vitest';
import {
  colorOf, createDarkGame, createDeal, DARK_IDLE_LIMIT_PLIES, DARK_REPETITION_LIMIT, darkRepetitionCount,
  darkRequests, formatDarkRequest, formatDeal, parseDarkRequest, parseDeal, playDark, recordDark, replayDark,
  resolveDark, type DarkGame, type DarkPosition, type Piece, type Side,
} from '../src/index.ts';

const LETTERS = { k: 'king', a: 'advisor', b: 'elephant', n: 'horse', r: 'rook', c: 'cannon', p: 'pawn' } as const;
const piece = (letter: string): Piece => ({
  type: LETTERS[letter.toLowerCase() as keyof typeof LETTERS], side: letter === letter.toUpperCase() ? 'red' : 'black',
});

/** Rows from rank 3 down to rank 0, with `?` for a face-down piece; `hidden` lists what those are. */
function position(rows: string, hidden = '', change: Partial<DarkPosition> = {}): DarkPosition {
  const board = rows.trim().split(/\s+/).reverse().join('').split('')
    .map((char) => (char === '.' ? null : char === '?' ? 'hidden' as const : piece(char)));
  return { board, hidden: [...hidden].map(piece), turn: 'red', firstColor: 'red', idlePlies: 0, ...change };
}

const requests = (state: DarkPosition) => darkRequests(state).map(formatDarkRequest);
const play = (game: DarkGame, ...records: string[]): DarkGame => replayDark(records, game);

describe('the deal', () => {
  const letters = (deal: readonly Piece[]) => [...formatDeal(deal)].sort().join('');

  test('holds the full set of both colours, in the order the numbers decide', () => {
    const first = createDeal(() => 0);
    expect(letters(first)).toBe('AABBCCKNNPPPPPRRaabbccknnppppprr');
    expect(formatDeal(createDeal((n) => n - 1))).not.toBe(formatDeal(first));
  });

  test('survives being written down, and a wrong set is refused', () => {
    const deal = createDeal((n) => n >> 1);
    expect(parseDeal(formatDeal(deal))).toEqual(deal);
    expect(() => parseDeal('K'.repeat(32))).toThrow();
    expect(() => parseDeal('K')).toThrow();
  });
});

describe('opening', () => {
  test('everything starts face down, so the first turn can only be a flip', () => {
    const game = createDarkGame();
    expect(requests(game.position)).toHaveLength(32);
    expect(requests(game.position)).toContain('a0');
    expect(requests(game.position)).toContain('h3');
  });

  test.each<[string, Side, Side]>([['a0=k', 'black', 'red'], ['a0=P', 'red', 'black']])(
    'after %s the first player has the colour that was turned up', (record, first, second) => {
      const game = play(createDarkGame(), record);
      expect([colorOf(game.position, 'red'), colorOf(game.position, 'black')]).toEqual([first, second]);
      expect(game.position.turn).toBe('black');
    },
  );

  test('colours are unknown before that', () => {
    expect(colorOf(createDarkGame().position, 'red')).toBeNull();
  });
});

describe('moving', () => {
  test('one step along a line onto an empty square, never onto a face-down piece', () => {
    expect(requests(position('........ .?...... .R...... ........', 'p'))).toEqual(['b2', 'b1b0', 'b1a1', 'b1c1']);
  });

  test('a player moves only the own colour, whichever seat that is', () => {
    const state = position('........ ........ .R...r.. ........', '', { firstColor: 'black' });
    expect(requests(state).every((text) => text.startsWith('f1'))).toBe(true);
  });

  test.each([
    ['K', 'a', true], ['K', 'k', true], ['K', 'p', false], ['P', 'k', true], ['P', 'p', true], ['P', 'c', false],
    ['A', 'k', false], ['A', 'b', true], ['B', 'r', true], ['R', 'n', true], ['R', 'b', false], ['N', 'c', true],
    ['N', 'r', false], ['R', 'R', false],
  ])('%s takes %s next to it: %s', (attacker, target, allowed) => {
    expect(requests(position(`........ ........ .${attacker}${target}..... ........`)).includes('b1c1')).toBe(allowed);
  });

  test('a cannon takes anything beyond exactly one piece, face down or not', () => {
    const state = position('.k...... ........ .?...... .C.pk.r.', 'p');
    expect(requests(state)).toContain('b0b3');
    expect(requests(state)).toContain('b0e0');
    expect(requests(state)).not.toContain('b0d0');
    expect(requests(state)).not.toContain('b0g0');
  });

  test('a cannon takes neither its neighbour nor a face-down piece', () => {
    const state = position('........ ........ ........ .Cp?....', 'p');
    expect(requests(state)).not.toContain('b0c0');
    expect(requests(state)).not.toContain('b0d0');
  });

  test('illegal actions are refused', () => {
    const game = createDarkGame(position('........ ........ .R...... ?.......', 'k'));
    expect(playDark(game, { kind: 'move', from: 9, to: 11 })).toEqual({ ok: false, reason: 'illegal-move' });
    // Nothing but a black king is left to turn up.
    expect(playDark(game, { kind: 'flip', square: 0, piece: piece('K') })).toEqual({ ok: false, reason: 'illegal-move' });
    expect(playDark(game, { kind: 'flip', square: 5, piece: piece('k') })).toEqual({ ok: false, reason: 'illegal-move' });
  });
});

describe('the end', () => {
  test('taking the last enemy piece wins', () => {
    const game = play(createDarkGame(position('........ ........ .Rn..... ........')), 'b1c1');
    expect(game.result).toEqual({ winner: 'red', reason: 'all-captured' });
    expect(playDark(game, { kind: 'move', from: 10, to: 11 })).toEqual({ ok: false, reason: 'game-over' });
  });

  test('an enemy piece that is still face down keeps the game going', () => {
    expect(play(createDarkGame(position('........ ........ .Rn..... ?.......', 'p')), 'b1c1').result).toBeNull();
  });

  test('a player without any legal action loses', () => {
    const game = play(createDarkGame(position('........ ........ R....... p.A.....')), 'c0b0');
    expect(game.result).toEqual({ winner: 'red', reason: 'stalemate' });
  });

  test('too many plies without a flip or a capture is a draw', () => {
    expect(DARK_IDLE_LIMIT_PLIES).toBe(40);
    const near = position('k....... ........ .R...... ........', '', { idlePlies: DARK_IDLE_LIMIT_PLIES - 1 });
    expect(play(createDarkGame(near), 'b1c1').result).toEqual({ winner: null, reason: 'idle-limit' });
  });

  test('threefold repetition ends the game in a draw and can be replayed', () => {
    const start = createDarkGame(position('......k. ........ ........ R.......'));
    const afterCycle1 = play(start, 'a0b0', 'g3h3', 'b0a0', 'h3g3');
    expect(afterCycle1.result).toBeNull();
    expect(darkRepetitionCount(afterCycle1)).toBe(2);
    expect(DARK_REPETITION_LIMIT).toBe(3);

    const afterCycle2 = play(afterCycle1, 'a0b0', 'g3h3', 'b0a0', 'h3g3');
    expect(afterCycle2.result).toEqual({ winner: null, reason: 'repetition' });
    expect(replayDark(recordDark(afterCycle2), start)).toEqual(afterCycle2);
  });

  test('repetition count resets after a capture or flip', () => {
    const start = createDarkGame(position('k......? ........ .Rn..... ........', 'p'));
    const repeated = play(start, 'b1a1', 'a3a2', 'a1b1', 'a2a3');
    expect(darkRepetitionCount(repeated)).toBe(2);
    expect(darkRepetitionCount(play(repeated, 'b1c1'))).toBe(1);
    expect(darkRepetitionCount(play(repeated, 'h3=p'))).toBe(1);
  });

  test('flips and captures start that count again', () => {
    const near = position('kr...... ........ .Rn..... ?.......', 'p', { idlePlies: DARK_IDLE_LIMIT_PLIES - 1 });
    expect(play(createDarkGame(near), 'b1c1').position.idlePlies).toBe(0);
    expect(play(createDarkGame(near), 'a0=p').position.idlePlies).toBe(0);
  });
});

describe('records', () => {
  test('requests say nothing about the piece, and only well-formed ones are read', () => {
    expect(parseDarkRequest('b1')).toEqual({ kind: 'flip', square: 9 });
    expect(parseDarkRequest('b1c1')).toEqual({ kind: 'move', from: 9, to: 10 });
    for (const text of ['', 'i0', 'a4', 'a0a0', 'a0=K', 'a0b', 'a0b0c0']) expect(parseDarkRequest(text)).toBeNull();
  });

  test('a whole game can be rebuilt from its record alone', () => {
    const deal = createDeal((n) => n >> 1);
    let game = createDarkGame();
    for (let i = 0; !game.result; i++) {
      const legal = darkRequests(game.position);
      const outcome = playDark(game, resolveDark(legal[(i * 13) % legal.length]!, deal));
      if (!outcome.ok) throw new Error(outcome.reason);
      game = outcome.game;
    }
    expect(replayDark(recordDark(game))).toEqual(game);
  });

  test('a record that breaks the rules is refused', () => {
    expect(() => replayDark(['a0b0'])).toThrow('a0b0');
    expect(() => replayDark(['a0=K', 'b0=K'])).toThrow('b0=K');
    expect(() => replayDark(['a0=x'])).toThrow();
  });

  test('the notation names pieces and squares', () => {
    const game = play(createDarkGame(position('........ ........ .Rn..... ?......k', 'p')), 'b1c1', 'h0h1', 'a0=p');
    expect(game.history.map((entry) => entry.notation)).toEqual(['俥 b1 吃馬 c1', '將 h0 到 h1', 'a0 翻出卒']);
    expect(game.history.map((entry) => entry.color)).toEqual(['red', 'black', 'red']);
  });
});
