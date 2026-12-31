import type { MatchResult } from '@xiangqi/protocol';
import {
  createGame, formatMove, opponentOf, playMove, toChineseNotation, toPgn, undoMoves,
  type Game, type Move, type Side,
} from '@xiangqi/rules';
import { useEffect, useRef, useState } from 'react';
import { Board } from './board/Board.tsx';
import { SettingsButtons, useBoardSettings } from './boardSettings.tsx';
import { assessXiangqiSituation, useComputer, type Opponent } from './computer/useComputer.ts';
import { GameInfoDialog } from './GameInfoDialog.tsx';
import { resultHeadline, resultReason, SIDE_NAMES } from './labels.ts';
import {
  clearSession, loadXiangqiSession, saveXiangqiSession, type XiangqiSessionKey,
} from './localSession.ts';
import { recordLocalResult } from './localStats.ts';
import { MoveList } from './MoveList.tsx';
import { PlayerBar } from './PlayerBar.tsx';
import { Link } from './router.tsx';
import { cueFor, endCueFor, type Cue } from './sound/cues.ts';
import { triggerHaptic } from './sound/haptics.ts';
import {
  MAX_CONSECUTIVE_TIMEOUTS, pickAutoXiangqiMove, TURN_SECONDS, URGENT_SECONDS, useTurnCountdown,
} from './turnTimer.ts';

const BOTH_SIDES: readonly Side[] = ['red', 'black'];

interface LocalGameProps {
  readonly initialFen?: string;
  readonly initialGame?: Game;
  readonly initialTurnSeconds?: number;
  readonly sessionKey?: XiangqiSessionKey;
  readonly playCue?: ((cue: Cue) => void) | undefined;
  /** Without one, two people share the device. */
  readonly opponent?: Opponent<Game, Move>;
}

function downloadPgn(game: Game, opponent: Opponent<Game, Move> | undefined, winner: Side | null): void {
  const human = opponent?.human;
  const headers = {
    red: !opponent ? '紅方' : human === 'red' ? '你' : `電腦（${opponent.levelName}）`,
    black: !opponent ? '黑方' : human === 'black' ? '你' : `電腦（${opponent.levelName}）`,
    date: new Date(),
    winner,
  };
  const url = URL.createObjectURL(new Blob([toPgn(game, headers)], { type: 'application/x-chess-pgn' }));
  const anchor = Object.assign(document.createElement('a'), { href: url, download: 'xiangqi-local.pgn' });
  anchor.click();
  URL.revokeObjectURL(url);
}

function statusText(game: Game, result: MatchResult | null, inCheck: boolean, human: Side | undefined): string {
  if (result) return `${resultHeadline(result)}，${resultReason(result)}`;
  const { turn } = game.position;
  const next = human === undefined ? `輪到${SIDE_NAMES[turn]}` : turn === human ? '輪到你走棋' : '電腦思考中';
  return (inCheck ? '將軍！' : '') + next;
}

/** A game on this device, between two people or against the computer. */
export function LocalGame({
  initialFen,
  initialGame,
  initialTurnSeconds = TURN_SECONDS,
  sessionKey,
  playCue,
  opponent,
}: LocalGameProps) {
  const [game, setGame] = useState(() => initialGame ?? createGame(initialFen));
  const [savedResume, setSavedResume] = useState(() =>
    sessionKey === 'xiangqi-local' && initialGame === undefined && initialFen === undefined
      ? loadXiangqiSession('xiangqi-local')
      : null,
  );
  const [gameId, setGameId] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [resigning, setResigning] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [turnSeconds, setTurnSeconds] = useState(initialTurnSeconds);
  const [timeoutResult, setTimeoutResult] = useState<MatchResult | null>(null);
  const [resignResult, setResignResult] = useState<MatchResult | null>(null);
  const [timeouts, setTimeouts] = useState<Record<Side, number>>({ red: 0, black: 0 });
  const [timeoutNotice, setTimeoutNotice] = useState<string | null>(null);
  const [telegraphed, setTelegraphed] = useState<{ readonly square: number; readonly ply: number } | null>(null);
  const [reviewState, setReviewState] = useState<{ readonly gameId: number; readonly step: number } | null>(null);
  const recordedGameIdRef = useRef<number | null>(null);
  const settings = useBoardSettings();
  const human = opponent?.human;
  const { turn } = game.position;
  const activeResult: MatchResult | null = timeoutResult ?? resignResult ?? game.result;
  const isOver = activeResult !== null;
  const telegraphedSquare = telegraphed?.ply === game.history.length ? telegraphed.square : null;
  const totalPlies = game.history.length;
  const reviewStep = isOver && reviewState?.gameId === gameId ? reviewState.step : totalPlies;
  const displayedGame = isOver && reviewStep < totalPlies ? undoMoves(game, totalPlies - reviewStep) : game;
  const isViewingEnd = isOver && reviewStep === totalPlies;

  const latest = game.history.at(-1);
  const inCheck = !isOver && latest?.check === true;
  const bottomSide: Side = (human === 'black') !== settings.turned ? 'black' : 'red';
  const announcement = isViewingEnd
    ? resultHeadline(activeResult)
    : !isOver && inCheck ? '將軍' : null;
  // Against the computer, its answer goes together with the own move.
  const pliesToUndo = human !== undefined && turn === human ? 2 : 1;

  const applyMove = (move: Move) => {
    const outcome = playMove(game, move);
    if (!outcome.ok) return false;
    setSavedResume(null);
    setTelegraphed(null);
    setGame(outcome.game);
    const cue = outcome.game.result ? endCueFor(outcome.game.result, human) : cueFor(outcome.game);
    if (cue) {
      if (cue !== 'check') triggerHaptic(cue);
      if (!settings.muted) playCue?.(cue);
    }
    return true;
  };

  const handleManualMove = (move: Move) => {
    if (isOver) return;
    setConfirming(false);
    setResigning(false);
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
    if (isOver || turnSeconds === 0 || (human !== undefined && turn !== human)) return;
    const count = timeouts[turn] + 1;
    if (count >= MAX_CONSECUTIVE_TIMEOUTS) {
      const result: MatchResult = { winner: opponentOf(turn), reason: 'timeout' };
      setTimeoutResult(result);
      setTimeoutNotice(null);
      const endCue = endCueFor(result, human);
      triggerHaptic(endCue);
      if (!settings.muted) playCue?.(endCue);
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
    enabled: !isOver && turnSeconds > 0,
    turnKey: `${gameId}-${game.history.length}-${turnSeconds}`,
    seconds: turnSeconds > 0 ? turnSeconds : TURN_SECONDS,
    onTimeout: handleTimeout,
  });
  const isLow = isHumanTurn && turnSeconds > 0 && secondsLeft <= URGENT_SECONDS;

  const prevSecondsRef = useRef(secondsLeft);
  useEffect(() => {
    if (isLow && secondsLeft > 0 && secondsLeft < prevSecondsRef.current) {
      triggerHaptic('tick');
      if (!settings.muted) playCue?.('tick');
    }
    prevSecondsRef.current = secondsLeft;
  }, [isLow, secondsLeft, settings.muted, playCue]);

  useEffect(() => {
    if (!sessionKey) return;
    if (isOver || game.history.length === 0) {
      if (!savedResume) clearSession(sessionKey);
      return;
    }
    saveXiangqiSession(sessionKey, {
      initialFen: game.initialFen,
      moves: game.history.map((entry) => formatMove(entry.move)),
      human,
      level: opponent?.level,
      turnSeconds,
    });
  }, [sessionKey, isOver, game, human, opponent?.level, turnSeconds, savedResume]);

  useEffect(() => {
    if (!opponent || !activeResult || recordedGameIdRef.current === gameId) return;
    recordedGameIdRef.current = gameId;
    const outcome = activeResult.winner === null ? 'draw' : activeResult.winner === opponent.human ? 'win' : 'loss';
    recordLocalResult('xiangqi', opponent.level, outcome);
  }, [opponent, activeResult, gameId]);

  useEffect(() => {
    if (!isOver || totalPlies === 0 || infoOpen) return;
    const go = (to: number) => setReviewState({ gameId, step: Math.min(totalPlies, Math.max(0, to)) });
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') go(reviewStep - 1);
      else if (event.key === 'ArrowRight') go(reviewStep + 1);
      else if (event.key === 'Home') go(0);
      else if (event.key === 'End') go(totalPlies);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOver, totalPlies, infoOpen, gameId, reviewStep]);

  const gameForComputer = isOver ? { ...game, result: game.result ?? { winner: null, reason: 'move-limit' as const } } : game;
  const { hasFailed, hint, isHinting, requestHint } = useComputer(opponent, gameForComputer, applyMove, {
    assessSituation: assessXiangqiSituation,
    telegraphSquare: (move) => move.from,
    onTelegraph: (square) => {
      setTelegraphed(square === null ? null : { square, ply: game.history.length });
      if (square !== null && !settings.muted) playCue?.('select');
    },
  });

  const restart = () => {
    if (sessionKey) clearSession(sessionKey);
    setGameId((id) => id + 1);
    setGame(createGame(initialFen));
    setSavedResume(null);
    setTimeoutResult(null);
    setResignResult(null);
    setTimeouts({ red: 0, black: 0 });
    setTimeoutNotice(null);
    setTelegraphed(null);
    setReviewState(null);
    setConfirming(false);
    setResigning(false);
  };
  const resumeLocal = () => {
    if (!savedResume) return;
    setGameId((id) => id + 1);
    setGame(savedResume.game);
    setTurnSeconds(savedResume.turnSeconds);
    setSavedResume(null);
  };
  const dismissResume = () => {
    clearSession('xiangqi-local');
    setSavedResume(null);
  };
  const requestRestart = () => {
    if (isOver || game.history.length === 0) restart();
    else {
      setResigning(false);
      setConfirming(true);
    }
  };
  const confirmResign = () => {
    if (!opponent || isOver) return;
    const result: MatchResult = { winner: opponentOf(opponent.human), reason: 'resign' };
    setResigning(false);
    setResignResult(result);
    const endCue = endCueFor(result, human);
    triggerHaptic(endCue);
    if (!settings.muted) playCue?.(endCue);
  };
  const undo = () => {
    setGameId((id) => id + 1);
    setGame(undoMoves(game, pliesToUndo));
    setTimeoutResult(null);
    setResignResult(null);
    setTimeouts({ red: 0, black: 0 });
    setTimeoutNotice(null);
    setTelegraphed(null);
    setReviewState(null);
    setResigning(false);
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
          turnSeconds > 0 ? (
            <span className={isLow ? 'clock is-urgent' : 'clock'} role="timer" aria-label="剩餘秒數">
              {secondsLeft}
            </span>
          ) : (
            <span className="clock" aria-label="不限時">∞</span>
          )
        )}
      </PlayerBar>
    );
  };

  const hintNote = !isOver && isHumanTurn && hint ? `建議：${toChineseNotation(game.position, hint)}` : null;

  return (
    <main className="match">
      <h1><Link to="/">象棋</Link></h1>
      {player(opponentOf(bottomSide))}
      <Board
        game={displayedGame}
        flipped={bottomSide === 'black'}
        controls={isOver ? [] : human === undefined ? BOTH_SIDES : [human]}
        telegraphedSquare={isOver ? null : telegraphedSquare}
        hintSquares={!isOver && isHumanTurn && hint ? [hint.from, hint.to] : []}
        announcement={announcement}
        resultDetail={isViewingEnd ? resultReason(activeResult) : null}
        isOver={isViewingEnd}
        confirmMoves={settings.confirmMoves}
        onMove={handleManualMove}
        onSelect={handleSelect}
      />
      {player(bottomSide)}
      <section className="record" aria-label="對局紀錄">
        {savedResume && totalPlies === 0 && (
          <div className="resume-banner">
            <span>偵測到未完成的對局（{savedResume.game.history.length} 步）</span>
            <div className="resume-actions">
              <button type="button" className="is-primary" onClick={resumeLocal}>繼續上次對局</button>
              <button type="button" onClick={dismissResume}>忽略</button>
            </div>
          </div>
        )}
        <p role="status" className={isOver || inCheck || timeoutNotice ? 'status is-urgent' : 'status'}>
          {latest && <span className="visually-hidden">{`${SIDE_NAMES[latest.side]}${latest.notation}。`}</span>}
          {statusText(game, activeResult, inCheck, human)}
          {!isOver && (timeoutNotice ?? hintNote) && (
            <span className="status-note">{timeoutNotice ?? hintNote}</span>
          )}
        </p>
        {isOver && totalPlies > 0 && (
          <div className="local-review-bar" role="group" aria-label="復盤控制">
            <button type="button" disabled={reviewStep === 0} onClick={() => setReviewState({ gameId, step: 0 })}>開局</button>
            <button type="button" disabled={reviewStep === 0} onClick={() => setReviewState({ gameId, step: reviewStep - 1 })}>上一步</button>
            <button type="button" disabled={reviewStep === totalPlies} onClick={() => setReviewState({ gameId, step: reviewStep + 1 })}>下一步</button>
            <button type="button" disabled={reviewStep === totalPlies} onClick={() => setReviewState({ gameId, step: totalPlies })}>終局</button>
            <button type="button" onClick={() => downloadPgn(game, opponent, activeResult.winner)}>下載 PGN</button>
          </div>
        )}
        {hasFailed && <p role="alert" className="notice">電腦無法思考。請檢查網路，再重新整理頁面開始新的一局。</p>}
        <MoveList
          history={game.history}
          {...(isOver && totalPlies > 0 && {
            current: reviewStep,
            onSelect: (ply: number) => setReviewState({ gameId, step: ply }),
          })}
        />
      </section>
      <div className={confirming || resigning ? 'actions is-confirming' : 'actions'}>
        {confirming ? (
          <>
            <button type="button" className="is-primary" onClick={restart}>放棄並重新開始</button>
            <button type="button" onClick={() => setConfirming(false)}>繼續這局</button>
          </>
        ) : resigning ? (
          <>
            <button type="button" className="is-primary" onClick={confirmResign}>確定認輸</button>
            <button type="button" onClick={() => setResigning(false)}>繼續這局</button>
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
            {opponent && !isOver && (
              <>
                <button type="button" disabled={!isHumanTurn || isHinting} onClick={requestHint}>
                  {isHinting ? '思考中' : '提示'}
                </button>
                <button type="button" onClick={() => { setConfirming(false); setResigning(true); }}>認輸</button>
              </>
            )}
            <SettingsButtons settings={settings} />
            <button type="button" onClick={() => setInfoOpen(true)}>設定</button>
            <button type="button" className={isOver ? 'is-primary' : undefined} onClick={requestRestart}>
              {isOver ? '再來一局' : '新對局'}
            </button>
            <Link to="/" className="button">回大廳</Link>
          </>
        )}
      </div>
      <GameInfoDialog
        open={infoOpen}
        onClose={() => setInfoOpen(false)}
        variant="xiangqi"
        settings={settings}
        turnSeconds={turnSeconds}
        onTurnSecondsChange={setTurnSeconds}
      />
    </main>
  );
}
