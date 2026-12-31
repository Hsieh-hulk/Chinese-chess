// @vitest-environment jsdom
import { createDarkGame, createGame, parseDarkRequest, parseMove, playDark, playMove, replayGame, resolveDark, parseDeal, type DarkGame, type Game } from '@xiangqi/rules';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Computer } from '../src/computer/computer.ts';
import {
  assessDarkSituation, assessXiangqiSituation, humanPickupMs, humanThinkMs, MAX_THINK_MS,
} from '../src/computer/useComputer.ts';
import { saveXiangqiSession } from '../src/localSession.ts';
import { readLocalStats, summarizeVariantStats } from '../src/localStats.ts';
import { ComputerPage } from '../src/pages/ComputerPage.tsx';

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
  vi.useRealTimers();
});

const DEAL = parseDeal('KAABBRRNNCCPPPPPkaabbrrnnccppppp');

const flipDark = (game: DarkGame, square: number): DarkGame => {
  const outcome = playDark(game, resolveDark({ kind: 'flip', square }, DEAL));
  if (!outcome.ok) throw new Error(`Failed flip ${square}`);
  return outcome.game;
};

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const status = () => screen.getByRole('status').textContent;
const record = () => within(screen.getByRole('list', { name: '棋譜' }));
const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(6_000)));

function start(replies: string[], side = '紅方', playCue = vi.fn()) {
  const choose = vi.fn<Computer['choose']>(async () => parseMove(replies.shift()!)!);
  const close = vi.fn();
  const view = render(<ComputerPage createComputer={() => ({ choose, close })} playCue={playCue} />);
  fireEvent.click(screen.getByRole('radio', { name: '困難' }));
  fireEvent.click(screen.getByRole('radio', { name: side }));
  fireEvent.click(button('開始對弈'));
  return { choose, close, view, playCue };
}

test('humanThinkMs and humanPickupMs scale by situation and difficulty with cap', () => {
  expect(humanThinkMs('easy', 'forced', () => 0)).toBe(Math.round(450 * 0.9));
  expect(humanThinkMs('medium', 'opening', () => 0.5)).toBe(675);
  expect(humanThinkMs('medium', 'simple', () => 0)).toBe(550);
  expect(humanThinkMs('medium', 'normal', () => 1)).toBe(1_350);
  expect(humanThinkMs('medium', 'tactical', () => 0)).toBe(1_000);
  expect(humanThinkMs('hard', 'critical', () => 1)).toBe(MAX_THINK_MS);
  expect(humanPickupMs(() => 0)).toBe(180);
  expect(humanPickupMs(() => 1)).toBe(260);
});

test('assessDarkSituation classifies opening, simple, normal, tactical, critical, and forced turns', () => {
  expect(assessDarkSituation(createDarkGame(), { kind: 'flip', square: 0 })).toBe('opening');
  const twoUp = flipDark(flipDark(createDarkGame(), 0), 1);
  expect(assessDarkSituation(twoUp, { kind: 'flip', square: 2 })).toBe('simple');
  const fourUp = flipDark(flipDark(twoUp, 8), 16);
  expect(assessDarkSituation(fourUp, { kind: 'flip', square: 18 })).toBe('normal');
  expect(assessDarkSituation(fourUp, parseDarkRequest('a2a1')!)).toBe('tactical');
  const moveQuiet: DarkGame = {
    position: {
      board: fourUp.position.board.with(8, null),
      hidden: fourUp.position.hidden,
      turn: 'red',
      firstColor: 'red',
      idlePlies: 0,
    },
    history: fourUp.history,
    result: null,
  };
  expect(assessDarkSituation(moveQuiet, { kind: 'move', from: 16, to: 8 })).toBe('normal');
  const sixUp = flipDark(flipDark(fourUp, 2), 17);
  expect(assessDarkSituation(sixUp, { kind: 'flip', square: 4 })).toBe('tactical');
  expect(assessDarkSituation(sixUp, parseDarkRequest('a2a1')!)).toBe('critical');
  const emptyBoard = Array.from({ length: 32 }, () => null as null | { side: 'red' | 'black'; type: 'king' | 'pawn' });
  emptyBoard[0] = { side: 'red', type: 'king' };
  emptyBoard[31] = { side: 'black', type: 'king' };
  const endgame: DarkGame = {
    position: { board: emptyBoard, hidden: [], turn: 'red', firstColor: 'red', idlePlies: 0 },
    history: sixUp.history,
    result: null,
  };
  expect(assessDarkSituation(endgame, { kind: 'move', from: 0, to: 1 })).toBe('forced');
  emptyBoard[1] = { side: 'red', type: 'pawn' };
  emptyBoard[30] = { side: 'black', type: 'pawn' };
  expect(assessDarkSituation(endgame, { kind: 'move', from: 0, to: 8 })).toBe('critical');
});

test('assessXiangqiSituation classifies opening, normal, tactical, critical, and forced turns', () => {
  expect(assessXiangqiSituation(createGame(), parseMove('h2e2')!)).toBe('opening');
  const mid = replayGame('rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1', ['h2e2', 'h9g7', 'b0c2', 'b9c7']);
  expect(assessXiangqiSituation(mid, parseMove('a0b0')!)).toBe('normal');
  expect(assessXiangqiSituation(createGame('4k4/9/9/9/R3r4/9/9/9/9/4K4 w - - 0 1'), parseMove('a5e5')!)).toBe('tactical');
  const inCheckBase = createGame('4k4/r7r/9/9/R8/9/9/9/9/5K3 w - - 0 1');
  const checked = playMove(inCheckBase, parseMove('a5e5')!);
  if (!checked.ok) throw new Error('expected legal check');
  expect(assessXiangqiSituation(checked.game, parseMove('e9d9')!)).toBe('critical');
  const forced: Game = createGame('3k5/9/3R5/9/9/9/9/9/9/4K4 b - - 0 1');
  expect(assessXiangqiSituation(forced, parseMove('d9c9')!)).toBe('forced');
});

test('telegraphs the chosen piece before moving and plays select cue', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const { playCue } = start(['h9g7']);
  fireEvent.click(button('紅方炮 h2'));
  fireEvent.click(button('走到 e2'));
  // ply = 1 uses opening [500, 850] * hard 1.1 -> Math.round(675 * 1.1) = 743ms at 0.5; pickup -> 220ms at 0.5.
  await act(async () => void (await vi.advanceTimersByTimeAsync(743)));
  expect(document.querySelector('.selection-halo')).toBeTruthy();
  expect(document.querySelector('.piece.is-selected')).toBeTruthy();
  expect(playCue).toHaveBeenLastCalledWith('select');
  expect(record().queryByText('馬8進7')).toBeNull();
  await act(async () => void (await vi.advanceTimersByTimeAsync(220)));
  expect(record().getByText('馬8進7')).toBeTruthy();
  expect(document.querySelector('.selection-halo')).toBeNull();
});

test('undo during AI telegraph cancels pickup and clears halo without playing move', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  start(['h9g7']);
  fireEvent.click(button('紅方炮 h2'));
  fireEvent.click(button('走到 e2'));
  await act(async () => void (await vi.advanceTimersByTimeAsync(743)));
  expect(document.querySelector('.selection-halo')).toBeTruthy();
  fireEvent.click(button('悔棋'));
  expect(document.querySelector('.selection-halo')).toBeNull();
  await act(async () => void (await vi.advanceTimersByTimeAsync(1_000)));
  expect(record().queryByText('馬8進7')).toBeNull();
});

test('the computer answers at the chosen level, and only the own pieces can be moved', async () => {
  const { choose } = start(['h9g7']);
  fireEvent.click(button('紅方炮 h2'));
  fireEvent.click(button('走到 e2'));
  expect(status()).toContain('電腦思考中');
  expect(screen.queryByRole('button', { name: /^黑方/ })).toBeNull();
  await settle();
  expect(choose).toHaveBeenCalledWith(expect.anything(), 'hard');
  expect(record().getByText('馬8進7')).toBeTruthy();
  expect(status()).toContain('輪到你');
});

test('playing black lets the computer begin, with black at the bottom', async () => {
  start(['h2e2'], '黑方');
  await settle();
  expect(record().getByText('炮二平五')).toBeTruthy();
  expect([...document.querySelectorAll('[data-player]')].at(-1)?.getAttribute('data-player')).toBe('black');
  // There is nothing of the player's own to take back yet.
  expect(button('悔棋')).toHaveProperty('disabled', true);
});

test('undo takes back the answer together with the own move', async () => {
  start(['h9g7']);
  fireEvent.click(button('紅方炮 h2'));
  fireEvent.click(button('走到 e2'));
  await settle();
  fireEvent.click(button('悔棋'));
  expect(record().queryByText('炮二平五')).toBeNull();
  expect(status()).toContain('輪到你');
});

test('undo while the computer is thinking discards its answer', async () => {
  start(['h9g7']);
  fireEvent.click(button('紅方炮 h2'));
  fireEvent.click(button('走到 e2'));
  fireEvent.click(button('悔棋'));
  await settle();
  expect(record().queryByText('馬8進7')).toBeNull();
  expect(button('紅方炮 h2')).toBeTruthy();
});

test('an answer does not take away the question whether to give up', async () => {
  start(['h9g7']);
  fireEvent.click(button('紅方炮 h2'));
  fireEvent.click(button('走到 e2'));
  fireEvent.click(button('新對局'));
  await settle();
  expect(button('放棄並重新開始')).toBeTruthy();
});

test('leaving the page stops the computer', () => {
  const { close, view } = start([]);
  view.unmount();
  expect(close).toHaveBeenCalled();
});

test('supports AI hint highlighting that clears after moving', async () => {
  const { choose } = start(['h2e2', 'h9g7']);
  fireEvent.click(button('提示'));
  await act(async () => {
    await Promise.resolve();
  });
  expect(choose).toHaveBeenCalledWith(expect.anything(), 'medium');
  expect(status()).toContain('建議：炮二平五');
  expect(document.querySelectorAll('.hint-suggestion')).toHaveLength(2);
  fireEvent.click(button('紅方炮 h2'));
  fireEvent.click(button('走到 e2'));
  expect(document.querySelectorAll('.hint-suggestion')).toHaveLength(0);
});

test('supports resign confirmation and records local AI loss stats', () => {
  const { playCue } = start([]);
  fireEvent.click(button('認輸'));
  fireEvent.click(button('確定認輸'));
  expect(status()).toContain('黑方獲勝，認輸');
  expect(playCue).toHaveBeenLastCalledWith('lose');
  expect(summarizeVariantStats(readLocalStats(), 'xiangqi', 'hard')).toEqual({
    wins: 0, losses: 1, draws: 0, total: 1, winRate: 0,
  });
});

test('shows saved stats, unlimited timer option, and resumes saved AI session', () => {
  saveXiangqiSession('xiangqi-computer', {
    initialFen: 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1',
    moves: ['h2e2', 'h9g7'],
    human: 'red',
    level: 'hard',
    turnSeconds: 0,
  });
  localStorage.setItem('xiangqi-local-stats', JSON.stringify({
    xiangqi: { easy: { wins: 2, losses: 1, draws: 0 }, medium: { wins: 0, losses: 0, draws: 0 }, hard: { wins: 0, losses: 0, draws: 0 } },
    dark: { easy: { wins: 0, losses: 0, draws: 0 }, medium: { wins: 0, losses: 0, draws: 0 }, hard: { wins: 0, losses: 0, draws: 0 } },
  }));
  const choose = vi.fn<Computer['choose']>(async () => null);
  render(<ComputerPage createComputer={() => ({ choose, close: vi.fn() })} />);
  expect(screen.getByText(/本機人機戰績：2 勝 1 負 0 和/)).toBeTruthy();
  fireEvent.click(button('繼續上次對局'));
  expect(record().getByText('炮二平五')).toBeTruthy();
  expect(screen.getByLabelText('不限時').textContent).toBe('∞');
});
