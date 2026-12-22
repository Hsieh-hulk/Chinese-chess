import { expect, test } from 'vitest';
import { ratingChanges } from '../src/rating.ts';

const player = (rating: number, games = 100) => ({ rating, games });

test('equal players exchange half of K, and a draw changes nothing', () => {
  expect(ratingChanges(player(1200), player(1200), 'red')).toEqual({ red: 10, black: -10 });
  expect(ratingChanges(player(1200), player(1200), null)).toEqual({ red: 0, black: 0 });
});

test('an upset moves more points than an expected win', () => {
  expect(ratingChanges(player(1600), player(1200), 'red')).toEqual({ red: 2, black: -2 });
  expect(ratingChanges(player(1600), player(1200), 'black')).toEqual({ red: -18, black: 18 });
});

test('newcomers settle faster', () => {
  expect(ratingChanges(player(1200, 0), player(1200), 'red')).toEqual({ red: 20, black: -10 });
});

test('a rating never falls below the floor', () => {
  expect(ratingChanges(player(105), player(105), 'black').red).toBe(-5);
});
