// @vitest-environment jsdom
import { createDarkGame, parseDeal, playDark, resolveDark } from '@xiangqi/rules';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { remainingDarkPieces } from '../src/GameInfoDialog.tsx';
import {
  clearSession, loadDarkSession, loadXiangqiSession, saveDarkSession, saveXiangqiSession,
} from '../src/localSession.ts';
import { readLocalStats, recordLocalResult, summarizeVariantStats } from '../src/localStats.ts';
import { ModalDialog } from '../src/ModalDialog.tsx';

const DEAL = parseDeal('KAABBRRNNCCPPPPPkaabbrrnnccppppp');

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  cleanup();
});

describe('localStats', () => {
  test('records outcomes per variant and level and tolerates corrupt JSON', () => {
    localStorage.setItem('xiangqi-local-stats', '{not-json');
    expect(summarizeVariantStats(readLocalStats(), 'xiangqi')).toEqual({
      wins: 0, losses: 0, draws: 0, total: 0, winRate: 0,
    });
    recordLocalResult('xiangqi', 'easy', 'win');
    recordLocalResult('xiangqi', 'easy', 'loss');
    recordLocalResult('xiangqi', 'hard', 'draw');
    recordLocalResult('dark', 'medium', 'win');
    const stats = readLocalStats();
    expect(summarizeVariantStats(stats, 'xiangqi')).toEqual({
      wins: 1, losses: 1, draws: 1, total: 3, winRate: 33,
    });
    expect(summarizeVariantStats(stats, 'dark', 'medium')).toEqual({
      wins: 1, losses: 0, draws: 0, total: 1, winRate: 100,
    });
  });
});

describe('localSession', () => {
  test('saves, loads, and clears Xiangqi sessions while rejecting corrupt or empty data', () => {
    saveXiangqiSession('xiangqi-local', {
      initialFen: 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1',
      moves: [],
      turnSeconds: 20,
    });
    expect(loadXiangqiSession('xiangqi-local')).toBeNull();

    saveXiangqiSession('xiangqi-local', {
      initialFen: 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1',
      moves: ['h2e2'],
      turnSeconds: 45,
    });
    const loaded = loadXiangqiSession('xiangqi-local');
    expect(loaded?.game.history).toHaveLength(1);
    expect(loaded?.turnSeconds).toBe(45);

    localStorage.setItem('xiangqi-session-local', '{"bad":true}');
    expect(loadXiangqiSession('xiangqi-local')).toBeNull();
    expect(localStorage.getItem('xiangqi-session-local')).toBeNull();
    clearSession('xiangqi-local');
  });

  test('saves, loads, and rejects finished or corrupt dark sessions', () => {
    saveDarkSession('dark-local', { deal: DEAL, moves: ['a0=K', 'a2=k'], turnSeconds: 0 });
    const loaded = loadDarkSession('dark-local');
    expect(loaded?.game.history).toHaveLength(2);
    expect(loaded?.turnSeconds).toBe(0);

    localStorage.setItem('dark-session-local', 'not-json');
    expect(loadDarkSession('dark-local')).toBeNull();
    expect(localStorage.getItem('dark-session-local')).toBeNull();
  });
});

describe('remainingDarkPieces', () => {
  test('counts face-up and hidden pools accurately without exposing locations', () => {
    const start = createDarkGame();
    const afterFlip = playDark(start, resolveDark({ kind: 'flip', square: 0 }, DEAL));
    if (!afterFlip.ok) throw new Error('expected valid flip');
    const rows = remainingDarkPieces(afterFlip.game);
    const kingRow = rows.find((row) => row.type === 'king')!;
    expect(kingRow.redUp).toBe(1);
    expect(kingRow.redHidden).toBe(0);
    expect(kingRow.blackUp).toBe(0);
    expect(kingRow.blackHidden).toBe(1);
    expect(rows.find((row) => row.type === 'pawn')!.redHidden).toBe(5);
  });
});

describe('ModalDialog', () => {
  test('opens, closes via button, and handles outside pointer fallback when closedBy is missing', () => {
    const onClose = vi.fn();
    const { container, rerender } = render(
      <ModalDialog open title="測試對話框" onClose={onClose}>
        <p>內容</p>
      </ModalDialog>,
    );
    const dialog = container.querySelector('dialog')!;
    expect(dialog.hasAttribute('open')).toBe(true);
    vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue({
      left: 100, top: 100, right: 300, bottom: 300, width: 200, height: 200, x: 100, y: 100, toJSON: () => {},
    });

    fireEvent.click(screen.getByRole('button', { name: '關閉' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.pointerDown(dialog, { clientX: 20, clientY: 20 });
    fireEvent.pointerUp(dialog, { clientX: 20, clientY: 20 });
    expect(onClose).toHaveBeenCalledTimes(2);

    rerender(
      <ModalDialog open={false} title="測試對話框" onClose={onClose}>
        <p>內容</p>
      </ModalDialog>,
    );
    expect(dialog.hasAttribute('open')).toBe(false);
  });
});
