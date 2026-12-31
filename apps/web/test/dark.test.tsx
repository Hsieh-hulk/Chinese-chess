// @vitest-environment jsdom
import type { MatchSummary } from '@xiangqi/protocol';
import { parseDarkRequest, parseDeal } from '@xiangqi/rules';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../src/App.tsx';
import type { DarkComputer } from '../src/computer/computer.ts';
import { DarkBoard, pointToDarkSquare } from '../src/dark/DarkBoard.tsx';
import { DarkComputerPage } from '../src/dark/DarkComputerPage.tsx';
import { DarkLocalGame } from '../src/dark/DarkLocalGame.tsx';
import { saveDarkSession } from '../src/localSession.ts';
import { createFakeConnection, NOW, snapshot } from './fakeConnection.ts';

/** a0 to h0 hold K A A B B R R N, a1 a red horse; the black pieces lie on ranks 2 and 3, a king on a2. */
const DEAL = parseDeal('KAABBRRNNCCPPPPPkaabbrrnnccppppp');
/** Puts red king on a1 beneath black king on a2 so human can capture it on move 3. */
const LOSING_AI_DEAL = parseDeal('NAABBRRNKCCPPPPPkaabbrrnnccppppp');
/** Lets red capture a1=n from a0=K and black capture b1=N from b2=k for fast repetition cycles. */
const REP_DEAL = parseDeal('KAABBRRCnNCPPPPPakabbrrNnccppppp');

const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setInterval', 'clearInterval'] });
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});
afterEach(() => {
  cleanup();
  if (originalFonts) Object.defineProperty(document, 'fonts', originalFonts);
  else Reflect.deleteProperty(document, 'fonts');
  vi.useRealTimers();
});

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const status = () => screen.getByRole('status').textContent;
const flip = (square: string) => fireEvent.click(button(`蓋住的棋子 ${square}`));

async function open(path: string, answers: Parameters<typeof createFakeConnection>[0] = {}) {
  window.history.replaceState(null, '', path);
  const fake = createFakeConnection(answers);
  render(<App connection={fake.connection} />);
  await act(async () => {});
  return fake;
}

describe('home', () => {
  test('leads to dark chess against the computer and on one device', async () => {
    await open('/');
    fireEvent.click(screen.getByRole('link', { name: '和電腦玩暗棋' }));
    expect(screen.getByRole('heading', { name: '和電腦玩暗棋' })).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: '回大廳' }));
    fireEvent.click(screen.getByRole('link', { name: '同一台裝置玩暗棋' }));
    expect(screen.getAllByRole('button', { name: /^蓋住的棋子/ })).toHaveLength(32);
  });

  test('a room can be opened for dark chess, where one chooses who begins', async () => {
    const fake = await open('/', {
      'room:create': () => ({ ok: true, code: '884920' }),
      'room:join': () => ({ ok: true, room: snapshot({ status: 'waiting', variant: 'dark' }) }),
    });
    fireEvent.click(screen.getByRole('radio', { name: '暗棋' }));
    fireEvent.click(screen.getByRole('radio', { name: '先手' }));
    await act(async () => void fireEvent.click(button('建立房間')));
    expect(fake.sent.find(({ name }) => name === 'room:create')?.payload).toEqual({ mainMinutes: 10, side: 'red', variant: 'dark' });
    expect(await screen.findByText(/暗棋，你先手/)).toBeTruthy();
  });
});

describe('on one device', () => {
  const start = (playCue = vi.fn()) => {
    render(<DarkLocalGame createDeal={() => DEAL} playCue={playCue} />);
    return playCue;
  };

  test('the first flip decides the colours', () => {
    start();
    expect(status()).toContain('輪到先手');
    flip('a2');
    expect(screen.getByRole('img', { name: '黑方將 a2' })).toBeTruthy();
    expect(screen.queryByRole('list', { name: '棋譜' })).toBeNull();
    expect(status()).toContain('輪到紅方');
    expect(status()).toContain('還有 31 枚沒翻開');
  });

  test('a piece is moved by choosing it and then its target', () => {
    const playCue = start();
    for (const square of ['b0', 'a3', 'b1', 'a2']) flip(square);
    // Red's cannon on b1 cannot take next to itself; the elephant on a3 and the king on a2 are black.
    expect(screen.queryByRole('button', { name: /黑方將/ })).toBeNull();
    fireEvent.click(button('紅方仕 b0'));
    expect(screen.queryByRole('button', { name: /^走到/ })).toBeNull();
    fireEvent.click(button('紅方仕 b0'));
    flip('a1');
    fireEvent.click(button('黑方將 a2'));
    expect(document.querySelectorAll('.hint-zone, .hint-capture-zone').length).toBeGreaterThan(0);
    fireEvent.click(button('走到 a1，吃傌'));
    expect(screen.getByRole('img', { name: '黑方將 a1' })).toBeTruthy();
    expect(within(screen.getByRole('complementary', { name: '黑方吃子' })).getByText('傌')).toBeTruthy();
    expect(within(screen.getByRole('complementary', { name: '紅方吃子' })).queryByText('傌')).toBeNull();
    expect(playCue).toHaveBeenLastCalledWith('capture');
  });

  test('hides coordinate labels and renders flanking left and right captured trays without move list', () => {
    const { container } = render(<DarkLocalGame createDeal={() => DEAL} />);
    expect(container.querySelector('.square-names')).toBeNull();
    expect(screen.queryByRole('list', { name: '棋譜' })).toBeNull();
    expect(container.querySelector('.captured-slot-left')).toBeTruthy();
    expect(container.querySelector('.captured-slot-right')).toBeTruthy();
    expect(screen.getByRole('complementary', { name: '紅方吃子' })).toBeTruthy();
    expect(screen.getByRole('complementary', { name: '黑方吃子' })).toBeTruthy();
  });

  test('renders lightweight wood slab without feTurbulence filter and jade backs for hidden pieces', () => {
    const { container } = render(<DarkLocalGame createDeal={() => DEAL} />);
    expect(container.querySelector('.board-wood')).toBeTruthy();
    expect(container.querySelector('feTurbulence')).toBeNull();
    expect(container.querySelector('.board-wood-grain-overlay')).toBeTruthy();
    expect(container.querySelector('.board-slab-light')).toBeTruthy();
    expect(container.querySelector('.board-slab-shadow')).toBeTruthy();
    expect(container.querySelector('.board-bevel')).toBeNull();
    expect(container.querySelectorAll('.piece-hidden')).toHaveLength(32);
    expect(container.querySelectorAll('.piece-hidden .piece-back-face')).toHaveLength(32);
    expect(container.querySelectorAll('.piece-hidden .piece-back-emblem')).toHaveLength(32);
  });

  test('acts immediately on pointerDown and suppresses trailing click', () => {
    start();
    const a2 = button('蓋住的棋子 a2');
    fireEvent.pointerDown(a2, { pointerId: 1, button: 0, isPrimary: true, pointerType: 'touch' });
    // Flipped immediately before pointerUp or click fires.
    expect(screen.getByRole('img', { name: '黑方將 a2' })).toBeTruthy();
    fireEvent.pointerUp(window, { pointerId: 1, pointerType: 'touch' });
    fireEvent.click(a2);
    expect(status()).toContain('還有 31 枚沒翻開');
  });

  test('selects, moves on pointerDown, and deselects on tap release of already-selected piece', () => {
    start();
    for (const square of ['b0', 'a3', 'b1', 'a2', 'a1']) flip(square);
    const svg = screen.getByRole('group', { name: '棋盤' });
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, width: 552, height: 288, right: 552, bottom: 288, x: 0, y: 0, toJSON: () => {},
    });
    const center = (file: number, rank: number) => ({
      clientX: 12 + (file + 0.5) * 66,
      clientY: 12 + (3 - rank + 0.5) * 66,
    });
    const kingHit = button('黑方將 a2');
    fireEvent.pointerDown(kingHit, { pointerId: 1, button: 0, isPrimary: true, ...center(0, 2) });
    fireEvent.pointerUp(window, { pointerId: 1, ...center(0, 2) });
    expect(document.querySelector('.selection-halo')).toBeTruthy();

    fireEvent.pointerDown(kingHit, { pointerId: 2, button: 0, isPrimary: true, ...center(0, 2) });
    fireEvent.pointerUp(window, { pointerId: 2, ...center(0, 2) });
    expect(document.querySelector('.selection-halo')).toBeNull();

    fireEvent.pointerDown(kingHit, { pointerId: 3, button: 0, isPrimary: true, ...center(0, 2) });
    fireEvent.pointerUp(window, { pointerId: 3, ...center(0, 2) });
    const targetHit = button('走到 a1，吃傌');
    fireEvent.pointerDown(targetHit, { pointerId: 4, button: 0, isPrimary: true, ...center(0, 1) });
    expect(screen.getByRole('img', { name: '黑方將 a1' })).toBeTruthy();
  });

  test('supports dragging a face-up piece and cancels drops outside the board', () => {
    start();
    for (const square of ['b0', 'a3', 'b1', 'a2', 'a1']) flip(square);
    const svg = screen.getByRole('group', { name: '棋盤' });
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, width: 552, height: 288, right: 552, bottom: 288, x: 0, y: 0, toJSON: () => {},
    });
    const kingHit = button('黑方將 a2');
    const center = (file: number, rank: number) => ({
      clientX: 12 + (file + 0.5) * 66,
      clientY: 12 + (3 - rank + 0.5) * 66,
    });
    const a2 = center(0, 2);
    const a1 = center(0, 1);

    fireEvent.pointerDown(kingHit, { pointerId: 1, button: 0, isPrimary: true, ...a2 });
    fireEvent.pointerMove(window, { pointerId: 1, buttons: 1, clientX: -10, clientY: a2.clientY });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: -10, clientY: a2.clientY });
    expect(screen.queryByRole('img', { name: '黑方將 a1' })).toBeNull();

    fireEvent.pointerDown(kingHit, { pointerId: 2, button: 0, isPrimary: true, ...a2 });
    fireEvent.pointerMove(window, { pointerId: 2, buttons: 1, ...a1 });
    fireEvent.pointerUp(window, { pointerId: 2, ...a1 });
    expect(screen.getByRole('img', { name: '黑方將 a1' })).toBeTruthy();
  });

  test('protects adjacent face-down pieces from magnetic snapping', () => {
    start();
    for (const square of ['a0', 'a2', 'a1', 'b2', 'c0']) flip(square);
    const svg = screen.getByRole('group', { name: '棋盤' });
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, width: 552, height: 288, right: 552, bottom: 288, x: 0, y: 0, toJSON: () => {},
    });
    fireEvent.click(button('黑方將 a2'));
    const b1 = button('蓋住的棋子 b1');
    fireEvent.click(b1, { clientX: 12 + 66 + 4, clientY: 12 + 2.5 * 66 });
    expect(screen.queryByRole('button', { name: '蓋住的棋子 b1' })).toBeNull();
    expect(screen.queryByRole('img', { name: '黑方將 a1' })).toBeNull();
  });

  test('snaps an off-center tap on an empty square to an adjacent actionable piece', () => {
    start();
    for (const square of ['b0', 'a3', 'b1', 'a2', 'a1']) flip(square);
    // Move king a2 -> a1 leaving a2 empty, then flip b2? Actually just tap near a1 from empty a2 edge.
    fireEvent.click(button('黑方將 a2'));
    fireEvent.click(button('走到 a1，吃傌'));
    const svg = screen.getByRole('group', { name: '棋盤' });
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, width: 552, height: 288, right: 552, bottom: 288, x: 0, y: 0, toJSON: () => {},
    });
    const hits = document.querySelectorAll('.hit');
    // a2 (square 16) is empty; tap close to b2 (square 17, hidden) at x=12+66-4, y=12+1.5*66.
    fireEvent.pointerDown(hits[16]!, { pointerId: 10, button: 0, isPrimary: true, clientX: 12 + 62, clientY: 12 + 1.5 * 66 });
    expect(screen.queryByRole('button', { name: '蓋住的棋子 b2' })).toBeNull();
  });

  test('runs a 20s countdown, auto-moves on timeout, resets on manual play, and forfeits after 3 consecutive timeouts', () => {
    const playCue = start();
    const timer = () => screen.getByRole('timer', { name: '剩餘秒數' }).textContent;
    expect(timer()).toBe('20');
    act(() => void vi.advanceTimersByTime(15_000));
    expect(timer()).toBe('5');
    expect(document.querySelector('.turn-medallion.is-urgent')).toBeTruthy();
    act(() => void vi.advanceTimersByTime(5_000));
    // Red (first seat) timed out once; system auto-flipped a piece.
    expect(status()).toContain('超時，系統代走（第 1/3 次）');
    expect(status()).toContain('還有 31 枚沒翻開');
    expect(timer()).toBe('20');
    // Black seat plays manually -> keeps black streak at 0.
    flip(screen.getAllByRole('button', { name: /^蓋住的棋子/ })[0]!.getAttribute('aria-label')!.replace('蓋住的棋子 ', ''));
    expect(status()).not.toContain('超時，系統代走');
    // Red seat times out 2nd time.
    act(() => void vi.advanceTimersByTime(20_000));
    expect(status()).toContain('超時，系統代走（第 2/3 次）');
    // Black seat plays manually.
    flip(screen.getAllByRole('button', { name: /^蓋住的棋子/ })[0]!.getAttribute('aria-label')!.replace('蓋住的棋子 ', ''));
    // Red seat times out 3rd consecutive time -> forfeit!
    act(() => void vi.advanceTimersByTime(20_000));
    expect(status()).toContain('超時判負');
    expect(playCue).toHaveBeenLastCalledWith('end');
    expect(screen.queryByRole('button', { name: /^(蓋住的棋子|走到|[紅黑]方)/ })).toBeNull();
    fireEvent.click(button('再來一局'));
    expect(timer()).toBe('20');
    expect(status()).toContain('還有 32 枚沒翻開');
  });

  test('with confirmation on, a flip takes a second tap', () => {
    localStorage.setItem('xiangqi-confirm-moves', '1');
    start();
    flip('a0');
    expect(status()).toContain('還有 32 枚');
    fireEvent.click(button('確認翻開 a0'));
    expect(status()).toContain('還有 31 枚');
  });

  test('flips cannot be taken back, but a new game can be started', () => {
    start();
    flip('a0');
    expect(screen.queryByRole('button', { name: '悔棋' })).toBeNull();
    fireEvent.click(button('新對局'));
    fireEvent.click(button('放棄並重新開始'));
    expect(status()).toContain('還有 32 枚');
  });

  test('supports local draw offer with pause, refusal cooldown, and agreement', () => {
    const playCue = start();
    expect(button('求和')).toHaveProperty('disabled', true);
    flip('a0');
    expect(button('求和')).toHaveProperty('disabled', true);
    flip('a2');
    expect(button('求和')).toHaveProperty('disabled', false);

    fireEvent.click(button('求和'));
    expect(status()).toContain('紅方提出求和，等待對方回應');
    expect(screen.queryByRole('button', { name: /^蓋住的棋子/ })).toBeNull();
    fireEvent.click(button('拒絕'));
    expect(status()).toContain('對方不同意和棋');
    expect(button('求和')).toHaveProperty('disabled', true);

    // Advance 6 plies so red seat's cooldown expires on ply 8.
    for (const sq of ['b0', 'b2', 'c0', 'c2', 'd0', 'd2']) flip(sq);
    expect(button('求和')).toHaveProperty('disabled', false);
    fireEvent.click(button('求和'));
    fireEvent.click(button('同意和棋'));
    expect(status()).toContain('和棋，雙方同意和棋');
    expect(playCue).toHaveBeenLastCalledWith('end');
    expect(button('再來一局')).toBeTruthy();
  });

  test('shows live empty-move and repetition counters and draws on threefold repetition', () => {
    render(<DarkLocalGame createDeal={() => REP_DEAL} />);
    const move = (from: string | RegExp, to: string | RegExp) => {
      fireEvent.click(button(from));
      fireEvent.click(button(to));
    };
    flip('a0');
    flip('a1');
    move('紅方帥 a0', '走到 a1，吃馬');
    flip('b2');
    flip('b1');
    move('黑方將 b2', '走到 b1，吃傌');

    move('紅方帥 a1', '走到 a0');
    expect(status()).toContain('空步 1/40');
    move('黑方將 b1', '走到 b2');
    expect(status()).toContain('空步 2/40');
    move('紅方帥 a0', '走到 a1');
    move('黑方將 b2', '走到 b1');
    expect(status()).toContain('空步 4/40');
    expect(status()).toContain('重複 2/3');

    move('紅方帥 a1', '走到 a0');
    move('黑方將 b1', '走到 b2');
    move('紅方帥 a0', '走到 a1');
    move('黑方將 b2', '走到 b1');
    expect(status()).toContain('和棋，局面重複三次');
    expect(button('再來一局')).toBeTruthy();
  });

  test('plays distinct flip, select, and capture cues with tactile visual classes', () => {
    const playCue = start();
    flip('b0');
    expect(playCue).toHaveBeenLastCalledWith('flip');
    expect(document.querySelector('.piece.is-just-flipped')).toBeTruthy();
    expect(document.querySelector('.flip-ring')).toBeTruthy();
    for (const square of ['a3', 'b1', 'a2', 'a1']) flip(square);
    fireEvent.click(button('黑方將 a2'));
    expect(playCue).toHaveBeenLastCalledWith('select');
    expect(document.querySelector('.selection-halo')).toBeTruthy();
    fireEvent.click(button('走到 a1，吃傌'));
    expect(playCue).toHaveBeenLastCalledWith('capture');
    expect(document.querySelector('.capture-burst')).toBeTruthy();
  });

  test('preloads all 14 piece glyphs via document.fonts.load on mount', () => {
    const load = vi.fn(() => Promise.resolve([]));
    Object.defineProperty(document, 'fonts', { configurable: true, value: { load } });
    start();
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith('700 35px "LXGW WenKai TC"', '帥仕相俥傌炮兵將士象車馬包卒');
  });

  test('renders GPU html pieces and fx layers outside board svg with 2-sided 3D flip', () => {
    start();
    const svg = screen.getByRole('group', { name: '棋盤' });
    const piecesLayer = document.querySelector('.pieces-layer');
    expect(piecesLayer).toBeTruthy();
    expect(svg.contains(piecesLayer)).toBe(false);
    // All 32 hidden pieces keep their face-up side unmounted for DOM secrecy.
    expect(piecesLayer!.querySelectorAll('.piece-hidden .piece-side-back')).toHaveLength(32);
    expect(piecesLayer!.querySelectorAll('.piece-side-front')).toHaveLength(0);

    // Flip b0=A (red), setting firstColor='red'.
    flip('b0');
    const fxLayer = document.querySelector('.board-fx-layer');
    expect(fxLayer).toBeTruthy();
    expect(svg.contains(fxLayer)).toBe(false);
    const flipped = piecesLayer!.querySelector('.piece.is-just-flipped.is-flip-animating');
    expect(flipped).toBeTruthy();
    expect(flipped!.querySelector('.piece-flipper .piece-side-back')).toBeTruthy();
    expect(flipped!.querySelector('.piece-flipper .piece-side-front')).toBeTruthy();
    expect(fxLayer!.querySelector('.flip-ring')).toBeTruthy();

    // Flip a0=K (red) on black's turn so red can select a0 immediately and cancel flip animation.
    flip('a0');
    expect(piecesLayer!.querySelector('.piece.is-just-flipped.is-flip-animating')).toBeTruthy();
    fireEvent.click(button('紅方帥 a0'));
    expect(piecesLayer!.querySelector('.piece.is-flip-animating')).toBeNull();
    expect(piecesLayer!.querySelector('.piece.is-just-flipped .piece-side-front')).toBeTruthy();

    // Move to capture a face-up piece and verify capture-burst renders inside board-fx-layer.
    // b0=A (red), a0=K (red); flip 5 more squares so it is black's turn and black's king captures a1.
    for (const square of ['a3', 'b1', 'a2', 'a1', 'c0']) flip(square);
    fireEvent.click(button('黑方將 a2'));
    fireEvent.click(button('走到 a1，吃傌'));
    const nextFxLayer = document.querySelector('.board-fx-layer');
    expect(nextFxLayer).toBeTruthy();
    expect(svg.contains(nextFxLayer)).toBe(false);
    expect(nextFxLayer!.querySelector('.capture-burst')).toBeTruthy();
  });

  test('maps horizontal 8x4 dark board coordinates accurately', () => {
    // a3 (rank 3, file 0) sits at top-left; h0 (rank 0, file 7) sits at bottom-right.
    expect(pointToDarkSquare({ x: 12 + 0.5 * 66, y: 12 + 0.5 * 66 })).toBe(3 * 8 + 0);
    expect(pointToDarkSquare({ x: 12 + 7.5 * 66, y: 12 + 3.5 * 66 })).toBe(0 * 8 + 7);
    expect(pointToDarkSquare({ x: 5, y: 50 })).toBeNull();
    expect(pointToDarkSquare({ x: 552, y: 50 })).toBeNull();
    // Ensure DarkBoard import is referenced.
    expect(DarkBoard).toBeTypeOf('function');
  });

  test('renders rotate prompt on single-player dark routes only', async () => {
    await open('/dark');
    expect(screen.getByRole('heading', { name: '請將裝置轉為橫向' })).toBeTruthy();
    cleanup();

    await open('/dark/computer');
    expect(screen.getByRole('heading', { name: '請將裝置轉為橫向' })).toBeTruthy();
    cleanup();

    await open('/local');
    expect(screen.queryByRole('heading', { name: '請將裝置轉為橫向' })).toBeNull();
    cleanup();

    await open('/room/884920', {
      'room:join': () => ({ ok: true, room: snapshot({ variant: 'dark' }) }),
    });
    expect(screen.queryByRole('heading', { name: '請將裝置轉為橫向' })).toBeNull();
  });

  test('a whole game can be played to its end', () => {
    start();
    const press = (pattern: RegExp, turn: number) => {
      const found = screen.queryAllByRole('button', { name: pattern });
      if (found.length > 0) fireEvent.click(found[turn % found.length]!);
      return found.length > 0;
    };
    let turn = 0;
    while (!screen.queryByRole('button', { name: '再來一局' })) {
      turn += 1;
      if (turn > 3_000) throw new Error('The game does not end');
      if (press(/^走到 .*吃/, turn) || press(/^走到/, turn)) continue;
      if (turn % 3 === 0 && press(/^蓋住的棋子/, turn)) continue;
      if (!press(/^[紅黑]方/, turn)) press(/^蓋住的棋子/, turn);
    }
    expect(status()).toMatch(/獲勝|和棋/);
    expect(screen.queryByRole('button', { name: /^(蓋住的棋子|走到|[紅黑]方)/ })).toBeNull();
  }, 60_000);
});

describe('against the computer', () => {
  function start(replies: string[], seat: string, deal = DEAL) {
    const choose = vi.fn<DarkComputer['choose']>(async () => parseDarkRequest(replies.shift()!));
    render(<DarkComputerPage createComputer={() => ({ choose, close: vi.fn() })} createDeal={() => deal} />);
    fireEvent.click(screen.getByRole('radio', { name: '中等' }));
    fireEvent.click(screen.getByRole('radio', { name: seat }));
    fireEvent.click(button('開始對弈'));
    return choose;
  }

  test('it answers at the chosen level, without being told what is face down', async () => {
    const choose = start(['a2'], '先手');
    flip('a0');
    expect(status()).toContain('電腦思考中');
    expect(screen.queryByRole('button', { name: /^蓋住的棋子/ })).toBeNull();
    expect(await screen.findByRole('img', { name: '黑方將 a2' }, { timeout: 6_000 })).toBeTruthy();
    expect(choose.mock.calls[0]![1]).toBe('medium');
    expect(choose.mock.calls[0]![0].position.board.filter((cell) => cell === 'hidden')).toHaveLength(31);
    expect(JSON.stringify(choose.mock.calls[0])).not.toContain('deal');
    expect(status()).toContain('輪到你');
  });

  test('it begins when the player goes second', async () => {
    start(['a2'], '後手');
    expect(await screen.findByRole('img', { name: '黑方將 a2' }, { timeout: 6_000 })).toBeTruthy();
  });

  test('never times out the computer while it is thinking', () => {
    start(['a2'], '後手');
    expect(status()).toContain('電腦思考中');
    act(() => void vi.advanceTimersByTime(25_000));
    expect(status()).not.toContain('超時');
    expect(screen.getByRole('timer', { name: '剩餘秒數' }).textContent).toBe('0');
  });

  test('telegraphs a face-up capture briefly before moving while flips skip telegraphing', async () => {
    start(['a2', 'a2a1'], '先手');
    flip('a1');
    expect(document.querySelector('.selection-halo')).toBeNull();
    expect(await screen.findByRole('img', { name: '黑方將 a2' }, { timeout: 6_000 })).toBeTruthy();
    expect(document.querySelector('.selection-halo')).toBeNull();
    flip('b0');
    await waitFor(() => expect(document.querySelector('.selection-halo')).toBeTruthy(), { timeout: 6_000 });
    expect(await screen.findByRole('img', { name: '黑方將 a1' }, { timeout: 6_000 })).toBeTruthy();
    expect(document.querySelector('.selection-halo')).toBeNull();
  }, 15_000);

  test('declines an early equal draw offer and applies cooldown', async () => {
    start(['a2'], '先手');
    flip('a0');
    expect(await screen.findByRole('img', { name: '黑方將 a2' }, { timeout: 6_000 })).toBeTruthy();
    fireEvent.click(button('求和'));
    expect(status()).toContain('已向電腦求和，等待回覆…');
    await waitFor(() => expect(status()).toContain('電腦不同意和棋'), { timeout: 4_000 });
    expect(button('求和')).toHaveProperty('disabled', true);
  }, 15_000);

  test('accepts a draw offer when clearly behind in material', async () => {
    start(['a1', 'a0'], '先手', LOSING_AI_DEAL);
    flip('a2');
    expect(await screen.findByRole('img', { name: '紅方帥 a1' }, { timeout: 6_000 })).toBeTruthy();
    fireEvent.click(button('黑方將 a2'));
    fireEvent.click(button('走到 a1，吃帥'));
    expect(await screen.findByRole('img', { name: '紅方傌 a0' }, { timeout: 6_000 })).toBeTruthy();
    fireEvent.click(button('求和'));
    expect(status()).toContain('已向電腦求和，等待回覆…');
    await waitFor(() => expect(status()).toContain('和棋，雙方同意和棋'), { timeout: 4_000 });
    expect(button('再來一局')).toBeTruthy();
  }, 15_000);

  test('supports dark AI hint without leaking deal and opens piece tracker dialog', async () => {
    const choose = start(['a2'], '先手');
    fireEvent.click(button('提示'));
    await waitFor(() => expect(status()).toContain('建議：翻開 a2'));
    expect(JSON.stringify(choose.mock.calls[0])).not.toContain('deal');
    expect(document.querySelectorAll('.hint-suggestion')).toHaveLength(1);

    fireEvent.click(button('記牌'));
    const table = within(screen.getByRole('table'));
    expect(table.getByText('帥')).toBeTruthy();
    expect(table.getByText('將')).toBeTruthy();
    expect(table.getAllByText('1（未翻 1）')).toHaveLength(2);
    fireEvent.click(button('不限時'));
    fireEvent.click(button('關閉'));
    expect(screen.getByRole('timer', { name: '不限時' }).textContent).toBe('∞');
  });

  test('resumes saved dark AI session and allows dismissing end result card', () => {
    saveDarkSession('dark-computer', {
      deal: DEAL,
      moves: ['a0=K', 'a2=k'],
      human: 'red',
      level: 'medium',
      turnSeconds: 45,
    });
    const choose = vi.fn<DarkComputer['choose']>(async () => null);
    render(<DarkComputerPage createComputer={() => ({ choose, close: vi.fn() })} />);
    fireEvent.click(button('繼續上次對局'));
    expect(screen.getByRole('button', { name: '紅方帥 a0' })).toBeTruthy();
    expect(screen.getByRole('timer', { name: '剩餘秒數' }).textContent).toBe('45');
  });
});

describe('online', () => {
  const room = (change: Parameters<typeof snapshot>[0] = {}) => snapshot({ variant: 'dark', ...change });

  test('a flip is asked for by square, and shown when the server tells what it was', async () => {
    const fake = await open('/room/884920', {
      'room:join': () => ({ ok: true, room: room() }), 'game:move': () => new Promise(() => {}),
    });
    expect(screen.getByRole('heading', { name: '暗棋' })).toBeTruthy();
    await act(async () => flip('c1'));
    expect(fake.sent.at(-1)).toEqual({ name: 'game:move', payload: { code: '884920', move: 'c1', clientSeq: 1, ply: 0 } });
    expect(screen.queryByRole('button', { name: /^蓋住的棋子/ })).toBeNull();
    act(() => fake.announce(room({ moves: ['c1=k'], lastSeq: 1 })));
    expect(screen.getByRole('img', { name: '黑方將 c1' })).toBeTruthy();
    expect(screen.queryByRole('list', { name: '棋譜' })).toBeNull();
    expect(status()).toContain('等待對方走棋');
    // The first player turned up a black piece, so the opponent has red.
    expect(document.querySelector('[data-player="red"]')?.className).toContain('player-black');
    expect(document.querySelector('[data-player="black"]')?.className).toContain('player-red');
  });

  test('an own move is shown at once, and there is no undo', async () => {
    const moves = ['a0=K', 'a3=p', 'b0=A', 'b3=p', 'b1=c', 'c3=p'];
    await open('/room/884920', {
      'room:join': () => ({ ok: true, room: room({ moves: [...moves, 'a1=p', 'd3=p'] }) }), 'game:move': () => new Promise(() => {}),
    });
    expect(screen.queryByRole('button', { name: '悔棋' })).toBeNull();
    fireEvent.click(button('紅方仕 b0'));
    await act(async () => void fireEvent.click(button('走到 b1，吃包')));
    expect(screen.getByRole('img', { name: '紅方仕 b1' })).toBeTruthy();
    expect(within(screen.getByRole('complementary', { name: '紅方吃子' })).getByText('包')).toBeTruthy();
  });

  test('the result names the winner\'s colour', async () => {
    const result = { winner: 'red', reason: 'all-captured' } as const;
    await open('/room/884920', { 'room:join': () => ({ ok: true, room: room({ moves: ['a0=k'], status: 'finished', result }) }) });
    expect(status()).toContain('黑方獲勝，對方棋子全被吃光');
  });

  test('a visitor sees the same board without being able to touch it', async () => {
    await open('/watch/884920', { 'watch:join': () => ({ ok: true, room: room({ moves: ['a0=k'] }) }) });
    await waitFor(() => expect(status()).toContain('輪到紅方'));
    expect(screen.getByRole('img', { name: '黑方將 a0' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^蓋住的棋子/ })).toBeNull();
  });
});

describe('records', () => {
  const summary: MatchSummary = {
    id: '7d4b8c9e-2f8e-4d4e-9c55-0f7a7a3b8f00', variant: 'dark', ranked: false, you: 'black', plies: 2, endedAt: NOW,
    red: { name: '甲', rating: 1200, change: null }, black: { name: '乙', rating: 1200, change: null },
    result: { winner: 'red', reason: 'resign' },
  };

  test('the list says which game it was', async () => {
    await open('/me', {
      'match:list': () => ({ ok: true, page: { matches: [summary], next: null } }),
      'profile:get': () => ({ ok: true, profile: { name: '乙', rating: 1200, wins: 0, losses: 0, draws: 0, google: 'unavailable' } }),
    });
    expect(await screen.findByText('暗棋後手，對 甲')).toBeTruthy();
  });

  test('a game can be replayed, with pieces face down until their turn', async () => {
    await open(`/match/${summary.id}`, { 'match:get': () => ({ ok: true, match: { ...summary, moves: ['a0=k', 'b0=K'] } }) });
    expect(status()).toContain('黑方獲勝，認輸');
    expect(screen.getByRole('img', { name: '紅方帥 b0' })).toBeTruthy();
    fireEvent.click(button('上一步'));
    expect(screen.queryByRole('img', { name: '紅方帥 b0' })).toBeNull();
    expect(screen.getByRole('img', { name: '蓋住的棋子 b0' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '下載 PGN' })).toBeNull();
  });
});
