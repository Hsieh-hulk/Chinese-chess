import type { MatchResult } from '@xiangqi/protocol';
import {
  createGame, opponentOf, playMove, undoMoves, type Game, type Move, type Side,
} from '@xiangqi/rules';
import { useState } from 'react';
import { Board } from './board/Board.tsx';
import { SettingsButtons, useBoardSettings } from './boardSettings.tsx';
import { assessXiangqiSituation, useComputer, type Opponent } from './computer/useComputer.ts';
import { resultHeadline, resultReason, SIDE_NAMES } from './labels.ts';
import { MoveList } from './MoveList.tsx';
import { PlayerBar } from './PlayerBar.tsx';
import { Link } from './router.tsx';
import { cueFor, type Cue } from './sound/cues.ts';
import { triggerHaptic } from './sound/haptics.ts';
import { MAX_CONSECUTIVE_TIMEOUTS, pickAutoXiangqiMove, URGENT_SECONDS, useTurnCountdown } from './turnTimer.ts';

const BOTH_SIDES: readonly Side[] = ['red', 'black'];

interface LocalGameProps {
  readonly initialFen?: string;
  readonly playCue?: ((cue: Cue) => void) | undefined;
  /** Without one, two people share the device. */
  readonly opponent?: Opponent<Game, Move>;
}

function statusText(game: Game, result: MatchResult | null, inCheck: boolean, human: Side | undefined): string {
  if (result) return `${resultHeadline(result)}，${resultReason(result)}`;
  const { turn } = game.position;
  const next = human === undefined ? `輪到${SIDE_NAMES[turn]}` : turn === human ? '輪到你走棋' : '電腦思考中';
  return (inCheck ? '將軍！' : '') + next;
}

/** A game on this device, between two people or against the computer. */
export function LocalGame({ initialFen, playCue, opponent }: LocalGameProps) {
  const [game, setGame] = useState(() => createGame(initialFen));
  const [gameId, setGameId] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [timeoutResult, setTimeoutResult] = useState<MatchResult | null>(null);
  const [timeouts, setTimeouts] = useState<Record<Side, number>>({ red: 0, black: 0 });
  const [timeoutNotice, setTimeoutNotice] = useState<string | null>(null);
  const [telegraphed, setTelegraphed] = useState<{ readonly square: number; readonly ply: number } | null>(null);
  const settings = useBoardSettings();
  const human = opponent?.human;
  const { turn } = game.position;
  const activeResult: MatchResult | null = timeoutResult ?? game.result;
  const isOver = activeResult !== null;
  const telegraphedSquare = telegraphed?.ply === game.history.length ? telegraphed.square : null;

  const latest = game.history.at(-1);
  const inCheck = !isOver && latest?.check === true;
  const bottomSide: Side = (human === 'black') !== settings.turned ? 'black' : 'red';
  const announcement = activeResult ? resultHeadline(activeResult) : inCheck ? '將軍' : null;
  // Against the computer, its answer goes together with the own move.
  const pliesToUndo = human !== undefined && turn === human ? 2 : 1;

  const applyMove = (move: Move) => {
    const outcome = playMove(game, move);
    if (!outcome.ok) return false;
    setTelegraphed(null);
    setGame(outcome.game);
    const cue = cueFor(outcome.game);
    if (cue) {
      if (cue !== 'check') triggerHaptic(cue);
      if (!settings.muted) playCue?.(cue);
    }
    return true;
  };

  const handleManualMove = (move: Move) => {
    if (isOver) return;
    setConfirming(false);
    if (applyMove(move)) {
      setTimeoutNotice(null);
      setTimeouts((counts) => (counts[turn] === 0 ? counts : { ...counts, [turn]: 0 }));
    }
  };

  const handleSelect = () => {
    triggerHaptic('select');
    if (!settings.muted) playCue?.('select');
  };

  const handleTimeout = () => {
    if (isOver || (human !== undefined && turn !== human)) return;
    const count = timeouts[turn] + 1;
    if (count >= MAX_CONSECUTIVE_TIMEOUTS) {
      setTimeoutResult({ winner: opponentOf(turn), reason: 'timeout' });
      setTimeoutNotice(null);
      triggerHaptic('end');
      if (!settings.muted) playCue?.('end');
      return;
    }
    const auto = pickAutoXiangqiMove(game);
    if (!auto) return;
    if (applyMove(auto)) {
      setTimeouts((counts) => ({ ...counts, [turn]: count }));
      setTimeoutNotice(`超時，系統代走（第 ${count}/${MAX_CONSECUTIVE_TIMEOUTS} 次）`);
    }
  };

  const isHumanTurn = !isOver && (human === undefined || turn === human);
  const secondsLeft = useTurnCountdown({
    enabled: !isOver,
    turnKey: `${gameId}-${game.history.length}`,
    onTimeout: handleTimeout,
  });
  const isLow = isHumanTurn && secondsLeft <= URGENT_SECONDS;

  const gameForComputer = isOver ? { ...game, result: game.result ?? { winner: null, reason: 'move-limit' as const } } : game;
  const hasFailed = useComputer(opponent, gameForComputer, applyMove, {
    assessSituation: assessXiangqiSituation,
    telegraphSquare: (move) => move.from,
    onTelegraph: (square) => {
      setTelegraphed(square === null ? null : { square, ply: game.history.length });
      if (square !== null && !settings.muted) playCue?.('select');
    },
  });

  const restart = () => {
    setGameId((id) => id + 1);
    setGame(createGame(initialFen));
    setTimeoutResult(null);
    setTimeouts({ red: 0, black: 0 });
    setTimeoutNotice(null);
    setTelegraphed(null);
    setConfirming(false);
  };
  const requestRestart = () => {
    if (isOver || game.history.length === 0) restart();
    else setConfirming(true);
  };
  const undo = () => {
    setGameId((id) => id + 1);
    setGame(undoMoves(game, pliesToUndo));
    setTimeoutResult(null);
    setTimeouts({ red: 0, black: 0 });
    setTimeoutNotice(null);
    setTelegraphed(null);
  };

  const player = (side: Side) => {
    const isActive = !isOver && turn === side;
    const outcome = activeResult && (activeResult.winner === null ? '和棋' : activeResult.winner === side ? '勝' : '負');
    const name = !opponent ? SIDE_NAMES[side] : side === human ? '你' : `電腦（${opponent.levelName}）`;
    return (
      <PlayerBar
        side={side}
        name={name}
        note={outcome ?? (isActive ? '請走棋' : '等待對方')}
        isActive={isActive}
        isUrgent={isActive && isLow}
      >
        {isActive && (
          <span className={isLow ? 'clock is-urgent' : 'clock'} role="timer" aria-label="剩餘秒數">
            {secondsLeft}
          </span>
        )}
      </PlayerBar>
    );
  };

  return (
    <main className="match">
      <h1><Link to="/">象棋</Link></h1>
      {player(opponentOf(bottomSide))}
      <Board
        game={game}
        flipped={bottomSide === 'black'}
        controls={human === undefined ? BOTH_SIDES : [human]}
        telegraphedSquare={telegraphedSquare}
        announcement={announcement}
        isOver={isOver}
        confirmMoves={settings.confirmMoves}
        onMove={handleManualMove}
        onSelect={handleSelect}
      />
      {player(bottomSide)}
      <section className="record" aria-label="對局紀錄">
        <p role="status" className={isOver || inCheck || timeoutNotice ? 'status is-urgent' : 'status'}>
          {latest && <span className="visually-hidden">{`${SIDE_NAMES[latest.side]}${latest.notation}。`}</span>}
          {statusText(game, activeResult, inCheck, human)}
          {!isOver && timeoutNotice && <span className="status-note">{timeoutNotice}</span>}
        </p>
        {hasFailed && <p role="alert" className="notice">電腦無法思考。請檢查網路，再重新整理頁面開始新的一局。</p>}
        <MoveList history={game.history} />
      </section>
      <div className={confirming ? 'actions is-confirming' : 'actions'}>
        {confirming ? (
          <>
            <button type="button" className="is-primary" onClick={restart}>放棄並重新開始</button>
            <button type="button" onClick={() => setConfirming(false)}>繼續這局</button>
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={game.history.length < pliesToUndo}
              onClick={undo}
            >
              悔棋
            </button>
            <SettingsButtons settings={settings} />
            <button type="button" className={isOver ? 'is-primary' : undefined} onClick={requestRestart}>
              {isOver ? '再來一局' : '新對局'}
            </button>
            <Link to="/" className="button">回大廳</Link>
          </>
        )}
      </div>
    </main>
  );
}
