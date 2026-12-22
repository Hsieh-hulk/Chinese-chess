import { expect, test } from 'vitest';
import { isMachineLike } from '../src/fairPlay.ts';

const repeat = (count: number, time: (i: number) => number) => Array.from({ length: count }, (_, i) => time(i));

test('a person thinks unevenly', () => {
  expect(isMachineLike(repeat(40, (i) => [900, 4_000, 14_000, 2_500, 30_000, 1_500][i % 6]!))).toBe(false);
});

test('an even rhythm over many moves stands out', () => {
  expect(isMachineLike(repeat(40, (i) => 5_000 + (i % 3) * 200))).toBe(true);
});

test('the opening is left out, since it is often played from memory', () => {
  expect(isMachineLike([...repeat(8, () => 500), ...repeat(25, (i) => 5_000 + (i % 4) * 150)])).toBe(true);
});

test('a short game says nothing', () => {
  expect(isMachineLike(repeat(20, () => 5_000))).toBe(false);
});

test('fast play in time trouble is not suspicious', () => {
  expect(isMachineLike(repeat(40, (i) => 300 + (i % 5) * 100))).toBe(false);
});
