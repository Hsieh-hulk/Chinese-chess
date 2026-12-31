// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../src/App.tsx';
import { createFakeConnection, NOW, snapshot } from './fakeConnection.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setInterval', 'clearInterval'] });
  localStorage.clear();
  window.history.replaceState(null, '', '/room/884920');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const status = () => screen.getByRole('status').textContent;

async function openRoom(room = snapshot(), playCue = vi.fn()) {
  const fake = createFakeConnection({ 'room:join': () => ({ ok: true, room }) });
  render(<App connection={fake.connection} playCue={playCue} />);
  await waitFor(() => expect(fake.sent[0]?.name).toBe('room:join'));
  await act(async () => {});
  return { ...fake, playCue };
}

const playCannon = async () => {
  fireEvent.click(button('紅方炮 h2'));
  await act(async () => void fireEvent.click(button('走到 e2')));
};

describe('home', () => {
  beforeEach(() => window.history.replaceState(null, '', '/'));

  test('creating a room uses the chosen settings and opens it', async () => {
    const fake = createFakeConnection({
      'room:create': () => ({ ok: true, code: '884920' }),
      'room:join': () => ({ ok: true, room: snapshot({ status: 'waiting' }) }),
    });
    render(<App connection={fake.connection} />);
    fireEvent.click(screen.getByRole('radio', { name: '20 分' }));
    fireEvent.click(screen.getByRole('radio', { name: '黑方' }));
    await act(async () => void fireEvent.click(button('建立房間')));
    expect(fake.sent.find((message) => message.name === 'room:create')).toEqual({ name: 'room:create', payload: { mainMinutes: 20, side: 'black' } });
    expect(window.location.pathname).toBe('/room/884920');
    expect(await screen.findByText('884 920')).toBeTruthy();
  });

  test('joining accepts a code typed with spaces and refuses an incomplete one', async () => {
    const fake = createFakeConnection({ 'room:join': () => ({ ok: true, room: snapshot() }) });
    render(<App connection={fake.connection} />);
    const input = screen.getByRole('textbox', { name: '房號' });
    fireEvent.change(input, { target: { value: '8849' } });
    fireEvent.click(button('加入房間'));
    expect(screen.getByRole('alert').textContent).toContain('6 位數字');
    fireEvent.change(input, { target: { value: '884 920' } });
    await act(async () => void fireEvent.click(button('加入房間')));
    expect(window.location.pathname).toBe('/room/884920');
  });

  test('playing xiangqi on this device is offered under its own heading, above dark chess', () => {
    render(<App connection={createFakeConnection({}).connection} />);
    const heading = screen.getByRole('heading', { level: 2, name: '象棋' });
    const section = within(heading.closest('section')!);
    expect(section.getByRole('link', { name: '和電腦下棋' }).getAttribute('href')).toBe('/computer');
    expect(section.getByRole('link', { name: '同一台裝置雙人對弈' }).getAttribute('href')).toBe('/local');
    expect(heading.compareDocumentPosition(screen.getByRole('heading', { name: '暗棋' }))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  test('a room created too late is given back instead of interrupting', async () => {
    let answer!: (reply: { ok: true; code: string }) => void;
    const fake = createFakeConnection({ 'room:create': () => new Promise((resolve) => (answer = resolve)) });
    render(<App connection={fake.connection} />);
    fireEvent.click(button('建立房間'));
    fireEvent.click(screen.getByRole('link', { name: '同一台裝置雙人對弈' }));
    await act(async () => answer({ ok: true, code: '884920' }));
    expect(window.location.pathname).toBe('/local');
    expect(fake.sent.at(-1)).toEqual({ name: 'room:leave', payload: { code: '884920' } });
  });

  test('a failure to create a room is explained', async () => {
    const fake = createFakeConnection({ 'room:create': () => ({ ok: false, error: 'timeout' }) });
    render(<App connection={fake.connection} />);
    await act(async () => void fireEvent.click(button('建立房間')));
    expect(screen.getByRole('alert').textContent).toContain('連不上伺服器');
  });
});

describe('room', () => {
  test('waiting shows the code and starts the match when the opponent arrives', async () => {
    const { announce } = await openRoom(snapshot({ status: 'waiting', players: { red: { name: 'a', rating: null, absentUntil: null }, black: null } }));
    expect(screen.getByText('884 920')).toBeTruthy();
    act(() => announce(snapshot()));
    expect(status()).toContain('輪到你走棋');
  });

  test.each([
    ['room-not-found', '找不到這個房間'],
    ['room-full', '房間已滿'],
  ] as const)('%s is explained with a way back', async (error, text) => {
    const fake = createFakeConnection({ 'room:join': () => ({ ok: false, error }) });
    render(<App connection={fake.connection} />);
    expect(await screen.findByText(new RegExp(text))).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: '回大廳' }));
    expect(button('建立房間')).toBeTruthy();
  });

  test('black sees the board from the own side and may only move black', async () => {
    const { announce } = await openRoom(snapshot({ you: 'black' }));
    const players = [...document.querySelectorAll('[data-player]')].map((n) => n.getAttribute('data-player'));
    expect(players).toEqual(['red', 'black']);
    expect(screen.queryByRole('button', { name: /^紅方/ })).toBeNull();
    act(() => announce(snapshot({ you: 'black', moves: ['h2e2'] })));
    expect(button('黑方馬 h9')).toBeTruthy();
  });

  test('a move is shown at once and locks the board until the server answers', async () => {
    let answer!: (reply: { ok: true }) => void;
    const room = await openRoom();
    room.answers['game:move'] = () => new Promise((resolve) => (answer = resolve));
    await playCannon();
    expect(room.sent.at(-1)).toEqual({ name: 'game:move', payload: { code: '884920', move: 'h2e2', clientSeq: 1, ply: 0 } });
    expect(screen.getByText('炮二平五')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^(紅|黑)方/ })).toBeNull();
    await act(async () => {
      room.announce(snapshot({ moves: ['h2e2'], lastSeq: 1 }));
      answer({ ok: true });
    });
    expect(status()).toContain('等待對方');
    expect(room.playCue.mock.calls).toEqual([['select'], ['move']]);
  });

  test('a refused move is taken back', async () => {
    const room = await openRoom();
    room.answers['game:move'] = () => ({ ok: false, error: 'illegal-move' });
    await playCannon();
    expect(screen.queryByText('炮二平五')).toBeNull();
    expect(button('紅方炮 h2')).toBeTruthy();
  });

  test('a move lost with the connection is sent again under the same number', async () => {
    const room = await openRoom();
    room.answers['game:move'] = () => ({ ok: false, error: 'timeout' });
    act(() => room.drop());
    expect(status()).toContain('重新連線');
    act(() => room.restore());
    await act(async () => {});
    room.answers['game:move'] = () => {
      room.drop();
      return { ok: false, error: 'timeout' };
    };
    await playCannon();
    room.answers['game:move'] = () => ({ ok: true });
    await act(async () => room.restore());
    await act(async () => {});
    const moves = room.sent.filter((message) => message.name === 'game:move');
    expect(moves).toHaveLength(2);
    expect(moves[1]).toEqual(moves[0]);
  });

  test('a move the server already has is not sent again', async () => {
    const room = await openRoom();
    room.answers['game:move'] = () => {
      room.drop();
      return { ok: false, error: 'timeout' };
    };
    await playCannon();
    room.answers['room:join'] = () => ({ ok: true, room: snapshot({ moves: ['h2e2'], lastSeq: 1 }) });
    await act(async () => room.restore());
    await act(async () => {});
    expect(room.sent.filter((message) => message.name === 'game:move')).toHaveLength(1);
    expect(status()).toContain('等待對方');
  });

  test('the running clock counts down on server time', async () => {
    // This device's clock is an hour behind the server's.
    await openRoom(snapshot({ serverNow: NOW + 3_600_000, turnStartedAt: NOW + 3_600_000 - 5_000 }));
    const mine = within(document.querySelector<HTMLElement>('[data-player=red]')!);
    expect(mine.getByRole('timer').textContent).toBe('9:55');
    act(() => void vi.advanceTimersByTime(3_000));
    expect(mine.getByRole('timer').textContent).toBe('9:52');
    expect(mine.getByText(/步時 52 秒/)).toBeTruthy();
  });

  test('byoyomi and an absent opponent are shown', async () => {
    await openRoom(snapshot({
      clocks: { red: { mainLeft: 0, periodsLeft: 2 }, black: { mainLeft: 1_000, periodsLeft: 3 } },
      players: { red: { name: 'a', rating: null, absentUntil: null }, black: { name: 'b', rating: null, absentUntil: NOW + 48_000 } },
    }));
    expect(screen.getByText(/讀秒.*剩 2 次/)).toBeTruthy();
    expect(screen.getByText(/斷線.*48 秒/)).toBeTruthy();
  });

  test('an offer can be answered', async () => {
    const room = await openRoom(snapshot({ offer: { id: 4, kind: 'draw', from: 'black' } }));
    expect(status()).toContain('對方求和');
    await act(async () => void fireEvent.click(button('同意和棋')));
    expect(room.sent.at(-1)).toEqual({ name: 'game:answer', payload: { code: '884920', offerId: 4, accept: true } });
  });

  test('resigning asks first', async () => {
    const room = await openRoom();
    fireEvent.click(button('認輸'));
    expect(room.sent.at(-1)?.name).toBe('room:join');
    await act(async () => void fireEvent.click(button('確定認輸')));
    expect(room.sent.at(-1)?.name).toBe('game:resign');
  });

  test('a declined request explains why it cannot be repeated', async () => {
    const room = await openRoom();
    room.answers['game:offer'] = () => ({ ok: false, error: 'offer-declined' });
    await act(async () => void fireEvent.click(button('求和')));
    expect(screen.getByRole('alert').textContent).toContain('走一步棋後');
  });

  test('the end is announced once and a rematch can be asked for', async () => {
    const room = await openRoom();
    act(() => room.announce(snapshot({ status: 'finished', result: { winner: 'red', reason: 'timeout' } })));
    expect(status()).toMatch(/紅方獲勝.*超時/);
    expect(room.playCue).toHaveBeenCalledExactlyOnceWith('win');
    expect(screen.getByRole('link', { name: '回大廳' }).getAttribute('href')).toBe('/');
    await act(async () => void fireEvent.click(button('再來一局')));
    expect(room.sent.at(-1)).toEqual({ name: 'game:offer', payload: { code: '884920', kind: 'rematch' } });
  });

  test.each([
    ['black', 'lose'],
    [null, 'draw'],
  ] as const)('plays %s end cue for winner %s', async (winner, expectedCue) => {
    const room = await openRoom();
    act(() => room.announce(snapshot({ status: 'finished', result: { winner, reason: winner ? 'resign' : 'agreement' } })));
    expect(room.playCue).toHaveBeenCalledExactlyOnceWith(expectedCue);
  });

  test('a pending move is dropped when the position has changed underneath it', async () => {
    const room = await openRoom(snapshot({ moves: ['h2e2', 'h9g7'], lastSeq: 1 }));
    room.answers['game:move'] = () => {
      room.drop();
      return { ok: false, error: 'timeout' };
    };
    fireEvent.click(button('紅方傌 h0'));
    await act(async () => void fireEvent.click(button('走到 g2')));
    room.answers['room:join'] = () => ({ ok: true, room: snapshot({ moves: [], lastSeq: 1 }) });
    await act(async () => room.restore());
    await act(async () => {});
    expect(room.sent.filter((message) => message.name === 'game:move')).toHaveLength(1);
    expect(status()).toContain('輪到你走棋');
  });

  test('an unanswered resign question does not carry over into a rematch', async () => {
    const room = await openRoom();
    fireEvent.click(button('認輸'));
    act(() => room.announce(snapshot({ status: 'finished', result: { winner: 'red', reason: 'timeout' } })));
    act(() => room.announce(snapshot()));
    expect(screen.queryByRole('button', { name: '確定認輸' })).toBeNull();
  });

  test('leaving while still joining gives up the seat', async () => {
    let answer!: (reply: { ok: true; room: ReturnType<typeof snapshot> }) => void;
    const fake = createFakeConnection({ 'room:join': () => new Promise((resolve) => (answer = resolve)) });
    const view = render(<App connection={fake.connection} />);
    view.unmount();
    await act(async () => answer({ ok: true, room: snapshot() }));
    expect(fake.sent.at(-1)?.name).toBe('room:leave');
  });

  test('a temporary refusal to join is retried', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const fake = createFakeConnection({ 'room:join': () => ({ ok: false, error: 'too-many-requests' }) });
    render(<App connection={fake.connection} />);
    await act(async () => {});
    fake.answers['room:join'] = () => ({ ok: true, room: snapshot() });
    await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)));
    expect(status()).toContain('輪到你走棋');
  });

  test('the opponent having left is shown after the game, too', async () => {
    await openRoom(snapshot({
      status: 'finished',
      result: { winner: 'red', reason: 'resign' },
      players: { red: { name: 'a', rating: null, absentUntil: null }, black: { name: 'b', rating: null, absentUntil: NOW + 9_000 } },
    }));
    expect(screen.getByText('已離開')).toBeTruthy();
    expect(button('再來一局')).toHaveProperty('disabled', true);
  });

  test('a declined request is reported', async () => {
    await openRoom(snapshot({ declined: 'draw' }));
    expect(status()).toContain('對方不同意和棋');
    expect(button('求和')).toHaveProperty('disabled', true);
  });

  test('the opponent\'s move is read out', async () => {
    const room = await openRoom(snapshot({ you: 'black' }));
    act(() => room.announce(snapshot({ you: 'black', moves: ['h2e2'] })));
    expect(status()).toContain('紅方炮二平五');
  });

  test('a game in progress cannot be left by accident and is offered in the lobby', async () => {
    await openRoom();
    expect(screen.queryByRole('link', { name: '象棋' })).toBeNull();
    act(() => {
      window.history.replaceState(null, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(screen.getByRole('link', { name: /回到進行中的對局/ }).getAttribute('href')).toBe('/room/884920');
  });

  test('a finished game is no longer offered in the lobby', async () => {
    const room = await openRoom();
    act(() => room.announce(snapshot({ status: 'finished', result: { winner: 'red', reason: 'resign' } })));
    fireEvent.click(screen.getByRole('link', { name: '象棋' }));
    expect(screen.queryByRole('link', { name: /回到進行中的對局/ })).toBeNull();
  });

  test('an unplayable record from the server is reported instead of freezing', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const room = await openRoom();
    act(() => room.announce(snapshot({ moves: ['a0a9'] })));
    expect(screen.getByText(/重新整理/)).toBeTruthy();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  test('a ranked game shows ratings, offers no undo, and leads on to a review and the next game', async () => {
    const players = {
      red: { name: 'a', rating: 1200, absentUntil: null }, black: { name: 'b', rating: 1234, absentUntil: null },
    };
    const room = await openRoom(snapshot({ ranked: true, players, moves: ['h2e2'] }));
    expect(screen.getByText(/1234 分/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: '悔棋' })).toBeNull();
    act(() => room.announce(snapshot({
      ranked: true, players, moves: ['h2e2'], status: 'finished',
      result: { winner: 'red', reason: 'resign' }, ratingChange: { red: 20, black: -20 },
    })));
    expect(status()).toContain('積分 +20');
    expect(screen.getByRole('link', { name: '再配對一場' }).getAttribute('href')).toBe('/ranked');
    expect(screen.getByRole('link', { name: '復盤' }).getAttribute('href')).toMatch(/^\/match\/7d4b/);
  });

  test('a closed room says so', async () => {
    const room = await openRoom();
    act(() => room.closeRoom('884920'));
    expect(screen.getByText(/房間已關閉/)).toBeTruthy();
  });
});
