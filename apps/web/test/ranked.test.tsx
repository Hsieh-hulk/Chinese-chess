// @vitest-environment jsdom
import type { MatchDetail, MatchSummary, ProfileView } from '@xiangqi/protocol';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../src/App.tsx';
import { createFakeConnection, NOW, snapshot } from './fakeConnection.ts';

const ID = '7d4b8c9e-2f8e-4d4e-9c55-0f7a7a3b8f00';
const profile: ProfileView = { name: '棋友 3927', rating: 1216, wins: 8, losses: 5, draws: 1, google: 'available' };
const summary = (change: Partial<MatchSummary> = {}): MatchSummary => ({
  id: ID, variant: 'xiangqi', ranked: true, you: 'red', plies: 3, endedAt: NOW,
  red: { name: '棋友 3927', rating: 1200, change: 16 }, black: { name: '棋友 7474', rating: 1210, change: -16 },
  result: { winner: 'red', reason: 'checkmate' }, ...change,
});
const detail: MatchDetail = { ...summary(), moves: ['h2e2', 'h9g7', 'h0g2'] };

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const open = (path: string) => window.history.replaceState(null, '', path);

async function show(answers: Parameters<typeof createFakeConnection>[0]) {
  const fake = createFakeConnection(answers);
  render(<App connection={fake.connection} />);
  await act(async () => {});
  return fake;
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setInterval', 'clearInterval'] });
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('searching for an opponent', () => {
  beforeEach(() => open('/ranked'));

  test('shows the wait and opens the game once matched', async () => {
    const fake = await show({
      'queue:join': () => ({ ok: true, rating: 1200, code: null }), 'room:join': () => ({ ok: true, room: snapshot() }),
    });
    act(() => void vi.advanceTimersByTime(18_000));
    expect(screen.getByRole('timer').textContent).toBe('0:18');
    expect(screen.getByText(/積分 1200/)).toBeTruthy();
    await act(async () => fake.match('884920'));
    expect(window.location.pathname).toBe('/room/884920');
  });

  test('returns to a ranked game that is still going on', async () => {
    await show({ 'queue:join': () => ({ ok: true, rating: 1200, code: '884920' }), 'room:join': () => ({ ok: true, room: snapshot() }) });
    expect(window.location.pathname).toBe('/room/884920');
  });

  test('queues again after a lost connection, and leaves when cancelled', async () => {
    const fake = await show({ 'queue:join': () => ({ ok: true, rating: 1200, code: null }) });
    act(() => fake.drop());
    expect(screen.getByText(/重新連線/)).toBeTruthy();
    await act(async () => fake.restore());
    expect(fake.sent.filter((message) => message.name === 'queue:join')).toHaveLength(2);
    fireEvent.click(screen.getByRole('link', { name: '取消配對' }));
    expect(fake.sent.some((message) => message.name === 'queue:leave')).toBe(true);
  });

  test('a cancel that comes too late leads to the game', async () => {
    const fake = await show({
      'queue:join': () => ({ ok: true, rating: 1200, code: null }), 'queue:leave': () => ({ ok: true, code: '884920' }),
      'room:join': () => ({ ok: true, room: snapshot() }),
    });
    await act(async () => void fireEvent.click(screen.getByRole('link', { name: '取消配對' })));
    expect(window.location.pathname).toBe('/room/884920');
    expect(fake.sent.at(-1)?.name).toBe('room:join');
  });

  test('the search is not left behind in the history', async () => {
    const before = window.history.length;
    const fake = await show({ 'queue:join': () => ({ ok: true, rating: 1200, code: null }), 'room:join': () => ({ ok: true, room: snapshot() }) });
    await act(async () => fake.match('884920'));
    expect(window.history.length).toBe(before);
  });

  test('explains a refusal', async () => {
    await show({ 'queue:join': () => ({ ok: false, error: 'too-many-games' }) });
    expect(screen.getByRole('alert').textContent).toContain('3 局');
  });
});

describe('profile', () => {
  beforeEach(() => open('/me'));
  const page = (matches: MatchSummary[], next: number | null = null) => () => ({ ok: true, page: { matches, next } }) as const;

  test('shows the record and the matches from the player\'s side', async () => {
    const lost = summary({ id: ID.replace('7d', '8d'), you: 'black' });
    await show({ 'profile:get': () => ({ ok: true, profile }), 'match:list': page([summary(), lost]) });
    expect(screen.getByRole('heading', { name: '棋友 3927' })).toBeTruthy();
    expect(screen.getByText('1216')).toBeTruthy();
    const items = within(screen.getByRole('list', { name: '對局紀錄' })).getAllByRole('link');
    expect(items[0]!.textContent).toMatch(/勝.*執紅.*棋友 7474.*將死.*\+16/);
    expect(items[1]!.textContent).toMatch(/負.*執黑.*棋友 3927.*−16/);
  });

  test('loads further pages on request', async () => {
    const fake = await show({ 'profile:get': () => ({ ok: true, profile }), 'match:list': page([summary()], 7) });
    fake.answers['match:list'] = page([summary({ id: ID.replace('7d', '9d') })]);
    await act(async () => void fireEvent.click(button('顯示更早的對局')));
    expect(fake.sent.at(-1)).toEqual({ name: 'match:list', payload: { before: 7 } });
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: '顯示更早的對局' })).toBeNull();
  });

  test('offers Google only where it is available', async () => {
    await show({ 'profile:get': () => ({ ok: true, profile: { ...profile, google: 'unavailable' } }), 'match:list': page([]) });
    expect(screen.queryByRole('button', { name: /Google/ })).toBeNull();
    expect(screen.getByText(/還沒有對局/)).toBeTruthy();
  });

  test('returning from Google picks up the account', async () => {
    open('/me?login=done');
    const fake = createFakeConnection({ 'profile:get': () => ({ ok: true, profile: { ...profile, google: 'linked' } }), 'match:list': page([]) });
    const claimLogin = vi.spyOn(fake.connection, 'claimLogin');
    render(<App connection={fake.connection} />);
    await act(async () => {});
    expect(claimLogin).toHaveBeenCalledOnce();
    expect(window.location.search).toBe('');
    expect(screen.getByText(/已綁定 Google/)).toBeTruthy();
  });

  test('signing out waits until an unfinished game is over', async () => {
    localStorage.setItem('xiangqi-active-room', '884920');
    const fake = await show({ 'profile:get': () => ({ ok: true, profile: { ...profile, google: 'linked' } }), 'match:list': page([]) });
    fireEvent.click(button('在這個裝置登出'));
    expect(screen.getByRole('alert').textContent).toContain('還有一局沒下完');
    expect(fake.sent.some((message) => message.payload === 'signed out')).toBe(false);
  });

  test('a failed sign-in is explained', async () => {
    open('/me?login=failed');
    await show({ 'profile:get': () => ({ ok: true, profile }), 'match:list': page([]) });
    expect(screen.getByRole('alert').textContent).toContain('Google 登入沒有完成');
  });
});

describe('replay', () => {
  beforeEach(() => open(`/match/${ID}`));
  const step = () => screen.getByRole('status').textContent;

  test('starts at the end and moves through the game', async () => {
    await show({ 'match:get': () => ({ ok: true, match: detail }) });
    expect(step()).toContain('第 3 步，共 3 步');
    fireEvent.click(button('開局'));
    expect(step()).toContain('第 0 步');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(step()).toContain('第 1 步');
    fireEvent.click(button('馬8進7'));
    expect(step()).toContain('第 2 步');
    expect(button('下一步')).toHaveProperty('disabled', false);
    fireEvent.click(button('終局'));
    expect(button('下一步')).toHaveProperty('disabled', true);
  });

  test('plays by itself and stops at the end', async () => {
    await show({ 'match:get': () => ({ ok: true, match: detail }) });
    fireEvent.click(button('自動播放'));
    expect(step()).toContain('第 0 步');
    act(() => void vi.advanceTimersByTime(10_000));
    expect(step()).toContain('第 3 步');
    expect(button('自動播放')).toBeTruthy();
  });

  test('a missing match is explained', async () => {
    await show({ 'match:get': () => ({ ok: false, error: 'match-not-found' }) });
    expect(screen.getByText(/找不到這局棋/)).toBeTruthy();
  });

  test('toggles playback speed and supports Home, End, and Space shortcuts', async () => {
    await show({ 'match:get': () => ({ ok: true, match: detail }) });
    fireEvent.keyDown(window, { key: 'Home' });
    expect(step()).toContain('第 0 步');
    fireEvent.keyDown(window, { key: 'End' });
    expect(step()).toContain('第 3 步');

    const speed = button('速度 1×');
    fireEvent.click(speed);
    expect(button('速度 2×')).toBeTruthy();
    fireEvent.keyDown(window, { key: ' ' });
    expect(button('暫停')).toBeTruthy();
    act(() => void vi.advanceTimersByTime(600));
    expect(step()).toContain('第 1 步');
    fireEvent.keyDown(window, { key: ' ' });
    expect(button('自動播放')).toBeTruthy();
    fireEvent.click(button('速度 2×'));
    expect(button('速度 0.5×')).toBeTruthy();
  });
});

describe('waiting room', () => {
  test('copies the raw room code when requested', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    open('/room/884920');
    await show({
      'room:join': () => ({ ok: true, room: snapshot({ status: 'waiting' }) }),
    });
    await act(async () => void fireEvent.click(button('複製房號')));
    expect(writeText).toHaveBeenCalledWith('884920');
    expect(button('已複製房號')).toBeTruthy();
  });
});
