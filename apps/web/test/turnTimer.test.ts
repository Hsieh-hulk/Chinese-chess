// @vitest-environment jsdom
import { createDarkGame, createGame, parseDeal, playDark, replayGame, resolveDark, START_FEN, type DarkGame } from '@xiangqi/rules';
import { act, cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { describe, expect, test, vi } from 'vitest';
import { pickAutoDarkRequest, pickAutoXiangqiMove, useTurnCountdown } from '../src/turnTimer.ts';

const DEAL = parseDeal('KAABBRRNNCCPPPPPkaabbrrnnccppppp');

function flipAll(squares: readonly string[]): DarkGame {
  return squares.reduce((game, text) => {
    const file = text.charCodeAt(0) - 'a'.charCodeAt(0);
    const rank = Number(text[1]);
    const square = rank * 8 + file;
    const outcome = playDark(game, resolveDark({ kind: 'flip', square }, DEAL));
    if (!outcome.ok) throw new Error(`Failed to flip ${text}`);
    return outcome.game;
  }, createDarkGame());
}

describe('pickAutoDarkRequest', () => {
  test('returns null when game is over', () => {
    const finished: DarkGame = { ...createDarkGame(), result: { winner: 'red', reason: 'all-captured' } };
    expect(pickAutoDarkRequest(finished)).toBeNull();
  });

  test('chooses a flip when all pieces are hidden', () => {
    const request = pickAutoDarkRequest(createDarkGame(), () => 0);
    expect(request).toEqual({ kind: 'flip', square: 0 });
  });

  test('prefers highest-value capture over flips and quiet moves', () => {
    // a0=K (red), a2=k (black), b0=A (red), a1=N (red), b1=C (red), b2=a (black), c2=a (black), c0=A (red)
    // Flip a0(K), a2(k), b0(A), b2(a), a1(N), c2(a), c0(A) -> turn is black (c2 flipped last? 7 flips -> black turn)
    // Wait: DEAL indices:
    // 0:a0=K, 1:b0=A, 2:c0=A, 3:d0=B, 4:e0=B, 5:f0=R, 6:g0=R, 7:h0=N
    // 8:a1=N, 9:b1=C, 10:c1=C, 11:d1=P, 12:e1=P, 13:f1=P, 14:g1=P, 15:h1=P
    // 16:a2=k, 17:b2=a, 18:c2=a, 19:d2=b, 20:e2=b, 21:f2=r, 22:g2=r, 23:h2=n
    // Flips: a2(k), a1(N), b2(a), b1(C), a0(K) -> 5 flips (red=first=black, black=red); next is red (turn='black' plays red)
    // Wait: a2(k) first => firstColor='black'.
    // Then black seat (red) can move b1? No, b1(C) can't jump adjacent; let's let black(k on a2) capture N(a1) or A?
    // Even better: flip a2(k), a1(N), b2(a), b0(A) -> 4 flips -> turn='red' (color black).
    // Now black's k on a2 can capture red's N on a1 (square 16 -> 8).
    // Add a red king? No, k can't capture K, k can capture A(6), B(5), R(4), N(3), C(2).
    // Flip: a2(k), a1(N), b2(a), c0(A), a3(n) -> black turn after 6th flip: add d0(B)
    const game = flipAll(['a2', 'a1', 'b2', 'c0', 'b1', 'd0']);
    // a2=k (16), a1=N (8), b2=a (17), b1=C (9) -> turn='red' (black pieces).
    // k on a2 can capture N on a1 (value 3); a on b2 can capture C on b1 (value 2). Highest is N (16 -> 8)!
    expect(pickAutoDarkRequest(game, () => 0)).toEqual({ kind: 'move', from: 16, to: 8 });
  });

  test('falls back to a quiet move when all pieces are revealed and no capture exists', () => {
    const emptyBoard = Array.from({ length: 32 }, () => null as null | { side: 'red' | 'black'; type: 'king' | 'pawn' });
    emptyBoard[0] = { side: 'red', type: 'king' };
    emptyBoard[31] = { side: 'black', type: 'king' };
    const game: DarkGame = {
      position: { board: emptyBoard, hidden: [], turn: 'red', firstColor: 'red', idlePlies: 0 },
      history: [],
      result: null,
    };
    const request = pickAutoDarkRequest(game, () => 0);
    expect(request?.kind).toBe('move');
  });
});

describe('pickAutoXiangqiMove', () => {
  test('returns null when game is over', () => {
    const finished = replayGame('3k5/R8/9/9/9/9/9/9/9/1R2K4 w - - 0 1', ['b0b9']);
    expect(pickAutoXiangqiMove(finished)).toBeNull();
  });

  test('prefers highest-value capture over quiet moves', () => {
    const game = createGame('4k4/9/9/9/R3r4/9/9/9/9/4K4 w - - 0 1');
    expect(pickAutoXiangqiMove(game, () => 0)).toEqual({ from: 45, to: 49 });
  });

  test('returns a legal quiet move when no capture is available', () => {
    const move = pickAutoXiangqiMove(createGame(START_FEN), () => 0);
    expect(move).not.toBeNull();
  });
});

describe('useTurnCountdown', () => {
  test('does not re-render while the displayed whole second is unchanged', () => {
    vi.useFakeTimers();
    try {
      const renders = vi.fn();
      function Probe() {
        const seconds = useTurnCountdown({ enabled: true, turnKey: '0-0', seconds: 20, onTimeout: vi.fn() });
        renders(seconds);
        return createElement('span', null, seconds);
      }
      render(createElement(Probe));
      expect(renders).toHaveBeenCalledTimes(1);
      expect(renders).toHaveBeenLastCalledWith(20);

      act(() => void vi.advanceTimersByTime(800));
      expect(renders).toHaveBeenCalledTimes(1);

      act(() => void vi.advanceTimersByTime(200));
      expect(renders).toHaveBeenCalledTimes(2);
      expect(renders).toHaveBeenLastCalledWith(19);
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });
});
