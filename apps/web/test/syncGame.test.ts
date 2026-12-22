import { START_FEN, createGame, replayGame } from '@xiangqi/rules';
import { expect, test } from 'vitest';
import { formatClock } from '../src/online/formatClock.ts';
import { syncGame } from '../src/online/syncGame.ts';
import { parseRoute } from '../src/router.tsx';

test('continues from the known game, and rebuilds it after an undo or rematch', () => {
  const two = syncGame(createGame(), ['h2e2', 'h9g7']);
  expect(two).toEqual(replayGame(START_FEN, ['h2e2', 'h9g7']));
  expect(syncGame(two, ['h2e2', 'h9g7'])).toBe(two);
  expect(syncGame(two, ['h2e2']).history).toHaveLength(1);
  expect(syncGame(two, ['b2e2', 'h9g7']).history[0]?.notation).toBe('炮八平五');
});

test.each([
  [600_000, '10:00'], [599_001, '10:00'], [599_000, '9:59'], [61_000, '1:01'], [400, '0:01'], [0, '0:00'],
])('%d ms reads %s', (ms, text) => {
  expect(formatClock(ms)).toBe(text);
});

test.each([
  ['/', { page: 'home' }],
  ['/local', { page: 'local' }],
  ['/room/884920', { page: 'room', code: '884920' }],
  ['/room/88', { page: 'home' }],
  ['/ranked', { page: 'ranked' }],
  ['/me', { page: 'me' }],
  ['/match/7d4b8c9e-2f8e-4d4e-9c55-0f7a7a3b8f00', { page: 'match', id: '7d4b8c9e-2f8e-4d4e-9c55-0f7a7a3b8f00' }],
  ['/elsewhere', { page: 'home' }],
])('%s opens the right page', (path, route) => {
  expect(parseRoute(path)).toEqual(route);
});
