// @vitest-environment jsdom
import type { WatchSnapshot } from '@xiangqi/protocol';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../src/App.tsx';
import { createFakeConnection, NOW, snapshot } from './fakeConnection.ts';

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const watched = (change: Partial<WatchSnapshot> = {}): WatchSnapshot => ({ ...snapshot(), watchers: 2, ...change });

async function show(path: string, answers: Parameters<typeof createFakeConnection>[0]) {
  window.history.replaceState(null, '', path);
  const fake = createFakeConnection(answers);
  render(<App connection={fake.connection} />);
  await act(async () => {});
  return fake;
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('watching', () => {
  test('follows the game without being able to move', async () => {
    const fake = await show('/watch/884920', { 'watch:join': () => ({ ok: true, room: watched() }) });
    expect(screen.queryByRole('button', { name: /^(紅|黑)方/ })).toBeNull();
    expect(screen.getByText(/2 人觀戰/)).toBeTruthy();
    act(() => fake.watch(watched({ moves: ['h2e2'] })));
    expect(screen.getByText('炮二平五')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('輪到黑方');
  });

  test('comments of visitors fly by, and can be switched off for good', async () => {
    const fake = await show('/watch/884920', { 'watch:join': () => ({ ok: true, room: watched() }) });
    act(() => fake.say({ code: '884920', from: 'watcher', phrase: 'brilliant' }));
    expect(screen.getByText('這步妙！', { selector: '.barrage *' })).toBeTruthy();
    act(() => void vi.advanceTimersByTime(10_000));
    expect(document.querySelectorAll('.barrage > *')).toHaveLength(0);
    fireEvent.click(button('關閉彈幕'));
    act(() => fake.say({ code: '884920', from: 'watcher', phrase: 'brilliant' }));
    expect(document.querySelector('.barrage')).toBeNull();
    expect(button('開啟彈幕')).toBeTruthy();
  });

  test('the number of visitors is kept up to date', async () => {
    const fake = await show('/watch/884920', { 'watch:join': () => ({ ok: true, room: watched() }) });
    act(() => fake.count('884920', 7));
    expect(screen.getByText(/7 人觀戰/)).toBeTruthy();
  });

  test('a slow answer is waited for instead of giving up', async () => {
    const fake = await show('/watch/884920', { 'watch:join': () => ({ ok: false, error: 'timeout' }) });
    fake.answers['watch:join'] = () => ({ ok: true, room: watched() });
    await act(async () => void (await vi.advanceTimersByTimeAsync(4_000)));
    expect(screen.getByRole('status').textContent).toContain('輪到紅方');
  });

  test('a flood of comments does not cover the board', async () => {
    const fake = await show('/watch/884920', { 'watch:join': () => ({ ok: true, room: watched() }) });
    act(() => {
      for (let i = 0; i < 40; i++) fake.say({ code: '884920', from: 'watcher', phrase: 'cheer' });
    });
    expect(document.querySelectorAll('.barrage > *').length).toBeLessThanOrEqual(12);
  });

  test('visitors comment with prepared phrases', async () => {
    const fake = await show('/watch/884920', { 'watch:join': () => ({ ok: true, room: watched() }) });
    await act(async () => void fireEvent.click(button('加油！')));
    expect(fake.sent.at(-1)).toEqual({ name: 'chat:say', payload: { code: '884920', phrase: 'cheer' } });
  });

  test('a player following the link lands in the own game', async () => {
    await show('/watch/884920', {
      'watch:join': () => ({ ok: false, error: 'is-playing' }), 'room:join': () => ({ ok: true, room: snapshot() }),
    });
    expect(window.location.pathname).toBe('/room/884920');
  });

  test('the list leads to games in progress', async () => {
    await show('/watch', {
      'watch:list': () => ({
        ok: true,
        games: [{ code: '123456', red: { name: 'a', rating: 1500 }, black: { name: 'b', rating: 1480 }, plies: 21, watchers: 3 }],
      }),
    });
    expect(screen.getByRole('link', { name: /a（1500）.*b（1480）.*第 21 步.*3 人觀戰/ }).getAttribute('href')).toBe('/watch/123456');
  });

  test('a full room offers to watch', async () => {
    await show('/room/884920', { 'room:join': () => ({ ok: false, error: 'room-full' }) });
    expect(screen.getByRole('link', { name: '觀戰' }).getAttribute('href')).toBe('/watch/884920');
  });
});

describe('phrases between players', () => {
  test('are sent from the menu and shown when the opponent speaks', async () => {
    const fake = await show('/room/884920', { 'room:join': () => ({ ok: true, room: snapshot() }) });
    fireEvent.click(button('說句話'));
    await act(async () => void fireEvent.click(button('請多指教')));
    expect(fake.sent.at(-1)).toEqual({ name: 'chat:say', payload: { code: '884920', phrase: 'greeting' } });
    expect(screen.queryByRole('button', { name: '請多指教' })).toBeNull();
    act(() => fake.say({ code: '884920', from: 'black', phrase: 'hurry' }));
    expect(screen.getByText(/快點吧，我等得花兒都謝了/)).toBeTruthy();
    act(() => void vi.advanceTimersByTime(6_000));
    expect(screen.queryByText(/快點吧/)).toBeNull();
  });
});
