// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { LocalGame } from '../src/LocalGame.tsx';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const move = (from: string | RegExp, to: string | RegExp) => {
  fireEvent.click(button(from));
  fireEvent.click(button(to));
};
const moves = () => within(screen.getByRole('list', { name: '棋譜' }));

describe('LocalGame', () => {
  test('selecting a piece offers its legal squares, and choosing one plays the move', () => {
    const onCue = vi.fn();
    render(<LocalGame playCue={onCue} />);
    fireEvent.click(button('紅方傌 h0'));
    expect(screen.getAllByRole('button', { name: /^走到/ })).toHaveLength(2);

    fireEvent.click(button('走到 g2'));
    expect(moves().getByText('傌二進三')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('輪到黑方');
    expect(onCue.mock.calls).toEqual([['select'], ['move']]);
  });

  test('only the side to move can be selected', () => {
    render(<LocalGame />);
    expect(screen.queryByRole('button', { name: /^黑方/ })).toBeNull();
    move('紅方炮 h2', '走到 e2');
    expect(screen.queryByRole('button', { name: /^紅方/ })).toBeNull();
  });

  test('clicking the selected piece again, or Escape, clears the selection', () => {
    render(<LocalGame />);
    fireEvent.click(button('紅方炮 h2'));
    fireEvent.click(button('紅方炮 h2'));
    expect(screen.queryAllByRole('button', { name: /^走到/ })).toHaveLength(0);
    fireEvent.click(button('紅方炮 h2'));
    fireEvent.keyDown(button('紅方炮 h2'), { key: 'Escape' });
    expect(screen.queryAllByRole('button', { name: /^走到/ })).toHaveLength(0);
  });

  test('can be played from the keyboard', () => {
    render(<LocalGame />);
    fireEvent.keyDown(button('紅方炮 h2'), { key: 'Enter' });
    fireEvent.keyDown(button('走到 e2'), { key: ' ' });
    expect(moves().getByText('炮二平五')).toBeTruthy();
  });

  test('undo takes back one move and is unavailable at the start', () => {
    render(<LocalGame />);
    expect(button('悔棋')).toHaveProperty('disabled', true);
    move('紅方炮 h2', '走到 e2');
    fireEvent.click(button('悔棋'));
    expect(moves().queryByText('炮二平五')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('輪到紅方');
  });

  test('announces check', () => {
    render(<LocalGame initialFen="4k4/9/9/9/R8/9/9/9/9/5K3 w - - 0 1" />);
    move('紅方俥 a5', '走到 e5');
    expect(screen.getByRole('status').textContent).toContain('將軍');
  });

  test('shows captured pieces in the side tray and clears them on undo', () => {
    render(<LocalGame />);
    move('紅方炮 h2', '走到 e2');
    move('黑方馬 h9', '走到 g7');
    move('紅方炮 e2', '走到 e6，吃卒');
    expect(within(screen.getByRole('complementary', { name: '紅方吃子' })).getByText('卒')).toBeTruthy();
    fireEvent.click(button('悔棋'));
    expect(within(screen.getByRole('complementary', { name: '紅方吃子' })).queryByText('卒')).toBeNull();
  });

  test('snaps a near-edge tap on an empty intersection to the legal target without stealing own pieces', () => {
    const { container } = render(<LocalGame />);
    const svg = screen.getByRole('group', { name: '棋盤' });
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, width: 624, height: 690, right: 624, bottom: 690, x: 0, y: 0, toJSON: () => {},
    });
    fireEvent.click(button('紅方炮 h2'));
    // e1 (index 13) is empty; its top edge y=544 is 34 units from e2 (y=510), within 0.62 * 66 = 40.92.
    const hits = container.querySelectorAll('.hit');
    fireEvent.click(hits[13]!, { clientX: 312, clientY: 544 });
    expect(moves().getByText('炮二平五')).toBeTruthy();
  });

  test('announces the winner, stops play and offers another game at once', () => {
    render(<LocalGame initialFen="3k5/R8/9/9/9/9/9/9/9/1R2K4 w - - 0 1" />);
    move('紅方俥 b0', '走到 b9');
    expect(screen.getByRole('status').textContent).toMatch(/紅方獲勝.*將死/);
    expect(screen.queryByRole('button', { name: /^(紅方|黑方)/ })).toBeNull();
    fireEvent.click(button('再來一局'));
    expect(screen.getByRole('status').textContent).toContain('輪到紅方');
  });

  test('asks before discarding a game in progress', () => {
    render(<LocalGame />);
    move('紅方炮 h2', '走到 e2');
    fireEvent.click(button('新對局'));
    fireEvent.click(button('繼續這局'));
    expect(moves().getByText('炮二平五')).toBeTruthy();
    fireEvent.click(button('新對局'));
    fireEvent.click(button('放棄並重新開始'));
    expect(moves().queryByText('炮二平五')).toBeNull();
  });

  test('muting stops the sounds', () => {
    const onCue = vi.fn();
    render(<LocalGame playCue={onCue} />);
    fireEvent.click(button('關閉音效'));
    move('紅方炮 h2', '走到 e2');
    expect(onCue).not.toHaveBeenCalled();
    expect(button('開啟音效')).toBeTruthy();
  });

  test('describes the opponent and the last move to screen readers', () => {
    render(<LocalGame />);
    expect(screen.getAllByRole('img', { name: /^黑方/ })).toHaveLength(16);
    move('紅方炮 h2', '走到 e2');
    expect(screen.getByRole('status').textContent).toContain('紅方炮二平五');
  });

  test('keyboard focus stays on the square just played', () => {
    render(<LocalGame />);
    fireEvent.click(button('紅方炮 h2'));
    const target = button('走到 e2');
    target.focus();
    fireEvent.keyDown(target, { key: 'Enter' });
    expect(document.activeElement).toBe(screen.getByRole('img', { name: '紅方炮 e2' }));
  });

  test('with confirmation on, a move needs a second tap on its target', () => {
    render(<LocalGame />);
    fireEvent.click(button('開啟落子確認'));
    move('紅方炮 h2', '走到 e2');
    expect(moves().queryByText('炮二平五')).toBeNull();
    // Another target may still be chosen instead.
    fireEvent.click(button('走到 d2'));
    fireEvent.click(button('確認走到 d2'));
    expect(moves().getByText('炮二平六')).toBeTruthy();
  });

  test('an earlier proposal does not count after choosing another piece', () => {
    render(<LocalGame />);
    fireEvent.click(button('開啟落子確認'));
    move('紅方炮 h2', '走到 e2');
    fireEvent.click(button('紅方傌 b0'));
    fireEvent.click(button('紅方炮 h2'));
    fireEvent.click(button('走到 e2'));
    expect(moves().queryByText('炮二平五')).toBeNull();
  });

  test('sound and confirmation settings are remembered', () => {
    const view = render(<LocalGame />);
    fireEvent.click(button('開啟落子確認'));
    fireEvent.click(button('關閉音效'));
    view.unmount();
    render(<LocalGame />);
    expect(button('關閉落子確認')).toBeTruthy();
    expect(button('開啟音效')).toBeTruthy();
  });

  test('flipping puts black at the bottom', () => {
    const { container } = render(<LocalGame />);
    const order = () => [...container.querySelectorAll('[data-player]')].map((n) => n.getAttribute('data-player'));
    expect(order()).toEqual(['black', 'red']);
    fireEvent.click(button('翻轉棋盤'));
    expect(order()).toEqual(['red', 'black']);
  });

  test('offers a lobby link in the match actions', () => {
    render(<LocalGame />);
    expect(screen.getByRole('link', { name: '回大廳' }).getAttribute('href')).toBe('/');
  });

  test('20s turn timer auto-moves, resets on undo, and forfeits after 3 consecutive timeouts', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    try {
      render(<LocalGame />);
      expect(screen.getByRole('timer', { name: '剩餘秒數' }).textContent).toBe('20');
      act(() => void vi.advanceTimersByTime(20_000));
      expect(screen.getByRole('status').textContent).toContain('超時，系統代走（第 1/3 次）');
      expect(screen.getByRole('status').textContent).toContain('輪到黑方');
      // Undo clears timeout notice and resets timer.
      fireEvent.click(button('悔棋'));
      expect(screen.getByRole('status').textContent).toContain('輪到紅方');
      expect(screen.getByRole('timer', { name: '剩餘秒數' }).textContent).toBe('20');

      for (const expected of [1, 2]) {
        act(() => void vi.advanceTimersByTime(20_000));
        expect(screen.getByRole('status').textContent).toContain(`超時，系統代走（第 ${expected}/3 次）`);
        const pawn = screen.getAllByRole('button', { name: /^黑方卒/ })[0]!;
        fireEvent.click(pawn);
        fireEvent.click(screen.getAllByRole('button', { name: /^走到/ })[0]!);
      }
      act(() => void vi.advanceTimersByTime(20_000));
      expect(screen.getByRole('status').textContent).toContain('超時判負');
      expect(screen.queryByRole('button', { name: /^(紅方|黑方)/ })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  test('shows check king halo, capture burst, and material advantage badge', () => {
    const { container } = render(<LocalGame initialFen="4k4/9/9/9/R8/9/9/9/9/5K3 w - - 0 1" />);
    move('紅方俥 a5', '走到 e5');
    expect(container.querySelector('.check-king-halo')).toBeTruthy();

    cleanup();
    const captureView = render(<LocalGame />);
    move('紅方炮 h2', '走到 e2');
    move('黑方馬 h9', '走到 g7');
    move('紅方炮 e2', '走到 e6，吃卒');
    expect(captureView.container.querySelector('.capture-burst')).toBeTruthy();
    expect(within(screen.getByRole('complementary', { name: '紅方吃子' })).getByText('+1')).toBeTruthy();
  });

  test('supports dismissible result card and post-match inline review controls', () => {
    const { container } = render(<LocalGame initialFen="3k5/R8/9/9/9/9/9/9/9/1R2K4 w - - 0 1" />);
    move('紅方俥 b0', '走到 b9');
    expect(container.querySelector('.match-result-card')).toBeTruthy();
    fireEvent.click(button('查看棋盤'));
    expect(container.querySelector('.match-result-card')).toBeNull();

    const review = within(screen.getByRole('group', { name: '復盤控制' }));
    fireEvent.click(review.getByRole('button', { name: '開局' }));
    expect(review.getByRole('button', { name: '開局' })).toHaveProperty('disabled', true);
    expect(review.getByRole('button', { name: '下一步' })).toHaveProperty('disabled', false);
    fireEvent.click(review.getByRole('button', { name: '下一步' }));
    expect(review.getByRole('button', { name: '下一步' })).toHaveProperty('disabled', true);
    fireEvent.click(review.getByRole('button', { name: '上一步' }));
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(review.getByRole('button', { name: '終局' })).toHaveProperty('disabled', true);
    fireEvent.keyDown(window, { key: 'Home' });
    expect(review.getByRole('button', { name: '開局' })).toHaveProperty('disabled', true);
    fireEvent.keyDown(window, { key: 'End' });
    expect(review.getByRole('button', { name: '終局' })).toHaveProperty('disabled', true);
  });

  test('opens settings dialog to switch board theme and set unlimited timer', () => {
    render(<LocalGame />);
    fireEvent.click(button('設定'));
    fireEvent.click(button('墨韻夜盤'));
    expect(document.documentElement.dataset.boardTheme).toBe('slate');
    fireEvent.click(button('不限時'));
    fireEvent.click(button('關閉'));
    expect(screen.getByLabelText('不限時').textContent).toBe('∞');
  });
});
