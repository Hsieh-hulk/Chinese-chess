import { describe, expect, test } from 'vitest';
import {
  createGame, currentFen, isPlayable, parseMove, playMove, replayGame, START_FEN, undoMoves, type Game,
} from '../src/index.ts';

function play(game: Game, moves: string): Game {
  return moves.split(' ').reduce((state, text) => {
    const outcome = playMove(state, parseMove(text)!);
    if (!outcome.ok) throw new Error(`${text}: ${outcome.reason}`);
    return outcome.game;
  }, game);
}

describe('playing moves', () => {
  test('advances the turn, counters and history', () => {
    const game = play(createGame(), 'h2e2 h9g7');
    expect(currentFen(game)).toBe('rnbakab1r/9/1c4nc1/p1p1p1p1p/9/9/P1P1P1P1P/1C2C4/9/RNBAKABNR w - - 2 2');
    expect(game.history.map((h) => h.notation)).toEqual(['炮二平五', '馬8進7']);
    expect(game.result).toBeNull();
  });

  test('rejects an illegal move without changing the game', () => {
    const game = createGame();
    expect(playMove(game, parseMove('h2h8')!)).toEqual({ ok: false, reason: 'illegal-move' });
    expect(playMove(game, parseMove('h9g7')!)).toEqual({ ok: false, reason: 'illegal-move' });
    expect(currentFen(game)).toBe(START_FEN);
  });

  test('records captures', () => {
    const game = play(createGame(), 'h2e2 h9g7 e2e6');
    expect(game.history.at(-1)).toMatchObject({ captured: { side: 'black', type: 'pawn' }, check: false });
    expect(currentFen(game)).toMatch(/ b - - 0 2$/);
  });

  test('undo rebuilds the earlier state', () => {
    const one = play(createGame(), 'h2e2');
    const three = play(one, 'h9g7 h0g2');
    expect(undoMoves(three, 2)).toEqual(one);
    expect(undoMoves(one, 5)).toEqual(createGame());
  });

  test('replay reproduces a game from its moves and rejects a corrupt record', () => {
    const game = play(createGame(), 'h2e2 h9g7 h0g2');
    expect(replayGame(START_FEN, ['h2e2', 'h9g7', 'h0g2'])).toEqual(game);
    expect(() => replayGame(START_FEN, ['h2e2', 'zzzz'])).toThrow(/zzzz/);
    expect(() => replayGame(START_FEN, ['h2h9', 'h2e2'])).toThrow(/h2e2/);
  });
});

describe('decisive endings', () => {
  test('checkmate wins and ends the game', () => {
    const game = play(createGame('3k5/R8/9/9/9/9/9/9/9/1R2K4 w - - 0 1'), 'b0b9');
    expect(game.history.at(-1)?.check).toBe(true);
    expect(game.result).toEqual({ winner: 'red', reason: 'checkmate' });
    expect(playMove(game, parseMove('d9d8')!)).toEqual({ ok: false, reason: 'game-over' });
  });

  test('a side with no legal move loses even when not in check', () => {
    const game = play(createGame('3k5/9/4P4/9/9/9/9/9/9/4K4 w - - 0 1'), 'e7e8');
    expect(game.result).toEqual({ winner: 'red', reason: 'stalemate' });
  });

  test('a loaded position that is already lost is over', () => {
    expect(createGame('3k5/4P4/9/9/9/9/9/9/9/4K4 b - - 0 1').result).toEqual({ winner: 'red', reason: 'stalemate' });
  });
});

describe('draws', () => {
  test('120 plies without a capture is a draw', () => {
    const game = play(createGame('4k4/9/9/9/9/9/9/9/R8/3K5 w - - 119 90'), 'a1a2');
    expect(game.result).toEqual({ winner: null, reason: 'move-limit' });
  });

  test('a capture resets the limit', () => {
    const game = play(createGame('4k4/9/9/9/9/9/9/p8/R8/3K5 w - - 119 90'), 'a1a2');
    expect(game.result).toBeNull();
  });

  test('checkmate on the last allowed ply still wins', () => {
    const game = play(createGame('3k5/R8/9/9/9/9/9/9/9/1R2K4 w - - 119 90'), 'b0b9');
    expect(game.result).toEqual({ winner: 'red', reason: 'checkmate' });
  });

  test('no attacking pieces left is a draw', () => {
    const game = play(createGame('4k4/9/9/9/9/9/9/9/3p5/3K5 w - - 0 1'), 'd0d1');
    expect(game.result).toEqual({ winner: null, reason: 'insufficient-material' });
  });
});

describe('repetition', () => {
  const CHECKS = '4k4/9/9/9/R8/9/9/9/9/5K3 w - - 0 1';
  const CHASE = '4k4/9/9/1c5R1/9/9/9/9/9/3K5 b - - 0 1';

  test('idle repetition is a draw on the third occurrence, not the second', () => {
    const twice = play(createGame(), 'a0a1 a9a8 a1a0 a8a9');
    expect(twice.result).toBeNull();
    const thrice = play(twice, 'a0a1 a9a8 a1a0 a8a9');
    expect(thrice.result).toEqual({ winner: null, reason: 'repetition' });
  });

  test('perpetual check loses for the checking side', () => {
    const game = play(createGame(CHECKS), 'a5e5 e9d9 e5d5 d9e9 d5e5 e9d9 e5d5 d9e9 d5e5');
    expect(game.result).toEqual({ winner: 'black', reason: 'perpetual-check' });
  });

  test('perpetual chase of an unprotected piece loses for the chaser', () => {
    const game = play(createGame(CHASE), 'b6b4 h6h4 b4b6 h4h6 b6b4 h6h4 b4b6 h4h6');
    expect(game.result).toEqual({ winner: 'black', reason: 'perpetual-chase' });
  });

  test('repeatedly attacking a protected piece of lower value is a draw', () => {
    const guarded = CHASE.replace('4k4/', '1r2k4/');
    const game = play(createGame(guarded), 'b6b4 h6h4 b4b6 h4h6 b6b4 h6h4 b4b6 h4h6');
    expect(game.result).toEqual({ winner: null, reason: 'repetition' });
  });

  test('offering an exchange of rooks is not a chase', () => {
    const rooks = CHASE.replace('1c5R1', '1r5R1');
    const game = play(createGame(rooks), 'b6b4 h6h4 b4b6 h4h6 b6b4 h6h4 b4b6 h4h6');
    expect(game.result).toEqual({ winner: null, reason: 'repetition' });
  });

  test('a horse perpetually attacking a protected rook loses', () => {
    const game = play(
      createGame('1r2k4/9/9/1r7/3N5/9/9/9/9/3K5 b - - 0 1'),
      'b6b5 d5c3 b5b6 c3d5 b6b5 d5c3 b5b6 c3d5',
    );
    expect(game.result).toEqual({ winner: 'black', reason: 'perpetual-chase' });
  });
});

test('isPlayable offers only the side to move while the game is live', () => {
  const game = createGame();
  expect(isPlayable(game, 0)).toBe(true);
  expect(isPlayable(game, 81)).toBe(false);
  expect(isPlayable(game, 40)).toBe(false);
});
