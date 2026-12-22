// @vitest-environment jsdom
import { parseMove } from '@xiangqi/rules';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Computer } from '../src/computer/computer.ts';
import { ComputerPage } from '../src/pages/ComputerPage.tsx';

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const status = () => screen.getByRole('status').textContent;
const record = () => within(screen.getByRole('list', { name: '棋譜' }));
const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(2_000)));

function start(replies: string[], side = '紅方') {
  const choose = vi.fn<Computer['choose']>(async () => parseMove(replies.shift()!)!);
  const close = vi.fn();
  const view = render(<ComputerPage createComputer={() => ({ choose, close })} />);
  fireEvent.click(screen.getByRole('radio', { name: '困難' }));
  fireEvent.click(screen.getByRole('radio', { name: side }));
  fireEvent.click(button('開始對弈'));
  return { choose, close, view };
}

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
