import { expect, test } from 'vitest';
import { parseFen, parseMove, START_FEN, toChineseNotation } from '../src/index.ts';

const BLACK_START = START_FEN.replace(' w ', ' b ');

test.each([
  [START_FEN, 'h2e2', '炮二平五'],
  [START_FEN, 'h0g2', '傌二進三'],
  [START_FEN, 'i0i1', '俥一進一'],
  [START_FEN, 'c0e2', '相七進五'],
  [BLACK_START, 'h7e7', '包8平5'],
  [BLACK_START, 'b9c7', '馬2進3'],
  [BLACK_START, 'a9a8', '車1進1'],
  ['4k4/9/9/9/9/9/9/9/4A4/3K5 w - - 0 1', 'e1f0', '仕五退四'],
  ['4k4/9/9/R8/9/9/R8/9/9/3K5 w - - 0 1', 'a6a7', '前俥進一'],
  ['4k4/9/9/R8/9/9/R8/9/9/3K5 w - - 0 1', 'a3b3', '後俥平八'],
  ['4k4/r8/9/9/9/r8/9/9/9/3K5 b - - 0 1', 'a4a3', '前車進1'],
  ['4k4/9/P8/P8/P8/9/9/9/9/3K5 w - - 0 1', 'a6b6', '中兵平八'],
  ['4k4/P8/P8/P8/P8/9/9/9/9/3K5 w - - 0 1', 'a6b6', '三兵平八'],
  ['4k4/9/P1P6/P1P6/9/9/9/9/9/3K5 w - - 0 1', 'a7b7', '前九平八'],
  ['3k5/9/9/9/9/9/9/3A5/9/3AK4 w - - 0 1', 'd2e1', '仕六退五'],
])('%s %s reads %s', (fen, move, expected) => {
  expect(toChineseNotation(parseFen(fen), parseMove(move)!)).toBe(expected);
});

test('refuses to describe a move from an empty square', () => {
  expect(() => toChineseNotation(parseFen(START_FEN), parseMove('e4e5')!)).toThrow(/e4/);
});
