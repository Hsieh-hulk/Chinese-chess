import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Matchmaker } from '../src/matchmaker.ts';

beforeEach(() => vi.useFakeTimers({ now: 0 }));
afterEach(() => vi.useRealTimers());

function setup() {
  const pairs: string[][] = [];
  const matchmaker = new Matchmaker((a, b) => pairs.push([a.player.playerId, b.player.playerId].sort()));
  const add = (playerId: string, rating: number) => matchmaker.add({ playerId, name: playerId }, rating);
  return { matchmaker, pairs, add };
}

test('players of similar strength are paired at once', () => {
  const { pairs, add } = setup();
  add('a', 1200);
  add('b', 1290);
  expect(pairs).toEqual([['a', 'b']]);
});

test('the range widens until distant players meet', () => {
  const { pairs, add } = setup();
  add('a', 1200);
  add('b', 1500);
  vi.advanceTimersByTime(10_000);
  expect(pairs).toEqual([]);
  vi.advanceTimersByTime(15_000);
  expect(pairs).toEqual([['a', 'b']]);
});

test('the closest opponent is preferred', () => {
  const { pairs, add } = setup();
  add('far', 1000);
  add('near', 1390);
  add('me', 1200);
  vi.advanceTimersByTime(30_000);
  expect(pairs[0]).toEqual(['me', 'near']);
});

test('nobody is paired with themselves, after leaving, or twice', () => {
  const { matchmaker, pairs, add } = setup();
  add('a', 1200);
  add('a', 1200);
  matchmaker.remove('a');
  add('b', 1200);
  add('c', 1200);
  add('d', 1200);
  vi.advanceTimersByTime(60_000);
  expect(pairs).toEqual([['b', 'c']]);
  matchmaker.close();
});
