import { shouldAcceptDarkDraw } from '@xiangqi/ai';
import type { MatchResult } from '@xiangqi/protocol';
import {
  createDarkGame, createDeal, formatDarkSquare, opponentOf, playDark, recordDark, resolveDark,
  type DarkDeal, type DarkGame, type DarkRequest, type Side,
} from '@xiangqi/rules';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { SettingsButtons, useBoardSettings } from '../boardSettings.tsx';
import { assessDarkSituation, useComputer, type Opponent } from '../computer/useComputer.ts';
import { GameInfoDialog } from '../GameInfoDialog.tsx';
import { resultReason, SEAT_NAMES, SIDE_NAMES } from '../labels.ts';
import { clearSession, loadDarkSession, saveDarkSession, type DarkSessionKey } from '../localSession.ts';
import { recordLocalResult } from '../localStats.ts';
import { colorIn, darkNote, headlineOf, isDarkDrawNear, latestMove, seatName, type Played } from '../played.ts';
import { PlayerBar } from '../PlayerBar.tsx';
import { Link } from '../router.tsx';
import { cueFor, endCueFor, type Cue } from '../sound/cues.ts';
import { triggerHaptic } from '../sound/haptics.ts';
import {
  MAX_CONSECUTIVE_TIMEOUTS, pickAutoDarkRequest, TURN_SECONDS, URGENT_SECONDS, useTurnCountdown,
} from '../turnTimer.ts';
import { DarkBoard } from './DarkBoard.tsx';

const BOTH_SIDES_AND_SEATS: readonly Side[] = ['red', 'black'];
/** Minimum plies a seat must wait before offering a draw again after a refusal. */
export const DRAW_OFFER_COOLDOWN_PLIES = 6;
const AI_DRAW_REPLY_MS = 550;

const shuffledDeal = (): DarkDeal => createDeal((limit) => Math.floor(Math.random() * limit));

interface DarkLocalGameProps {
  readonly initialTable?: { readonly game: DarkGame; readonly deal: DarkDeal };
  readonly initialTurnSeconds?: number;
  readonly sessionKey?: DarkSessionKey;
  readonly playCue?: ((cue: Cue) => void) | undefined;
  /** Without one, two people share the device. */
  readonly opponent?: Opponent<DarkGame, DarkRequest>;
  readonly createDeal?: (() => DarkDeal) | undefined;
}

function statusText(played: Played & { variant: 'dark' }, result: MatchResult | null, human: Side | undefined): string {
  const { turn } = played.game.position;
  if (result) return `${headlineOf(played, result)}，${resultReason(result)}`;
  if (human === undefined) return `輪到${seatName(played, turn)}`;
  return turn === human ? '輪到你走棋' : '電腦思考中';
}

/** Dark chess on this device, between two people or against the computer. */
export function DarkLocalGame({
  initialTable,
  initialTurnSeconds = TURN_SECONDS,
  sessionKey,
  playCue,
  opponent,
  createDeal: deal = shuffledDeal,
}: DarkLocalGameProps) {
  const [table, setTable] = useState(() => initialTable ?? { game: createDarkGame(), deal: deal() });
  const [savedResume, setSavedResume] = useState(() =>
    sessionKey === 'dark-local' && initialTable === undefined ? loadDarkSession('dark-local') : null,
  );
  const [gameId, setGameId] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [turnSeconds, setTurnSeconds] = useState(initialTurnSeconds);
  const [overrideResult, setOverrideResult] = useState<MatchResult | null>(null);
  const [timeouts, setTimeouts] = useState<Record<Side, number>>({ red: 0, black: 0 });
  const [timeoutNotice, setTimeoutNotice] = useState<string | null>(null);
  const [drawOffer, setDrawOffer] = useState<{ readonly from: Side; readonly pendingAi: boolean } | null>(null);
  const [drawNotice, setDrawNotice] = useState<string | null>(null);
  const [drawDeclinedAt, setDrawDeclinedAt] = useState<Record<Side, number | null>>({ red: null, black: null });
  const [telegraphed, setTelegraphed] = useState<{ readonly square: number; readonly ply: number } | null>(null);
  const recordedGameIdRef = useRef<number | null>(null);
  const settings = useBoardSettings();
  const { game } = table;
  const played = { variant: 'dark', game } as const;
  const human = opponent?.human;
  const bottomSeat = human ?? 'red';
  const topSeat = opponentOf(bottomSeat);
  const activeResult: MatchResult | null = overrideResult ?? game.result;
  const isOver = activeResult !== null;
  const activeSeat = game.position.turn;
  const telegraphedSquare = telegraphed?.ply === game.history.length ? telegraphed.square : null;

  const applyRequest = (request: DarkRequest) => {
    const outcome = playDark(game, resolveDark(request, table.deal));
    if (!outcome.ok) return false;
    setSavedResume(null);
    setTelegraphed(null);
    setDrawNotice(null);
    setTable({ ...table, game: outcome.game });
    const cue = outcome.game.result ? endCueFor(outcome.game.result, human) : cueFor(outcome.game);
    if (cue) {
      if (cue !== 'check') triggerHaptic(cue);
      if (!settings.muted) playCue?.(cue);
    }
    return true;
  };

  const handleManualRequest = (request: DarkRequest) => {
    if (isOver || drawOffer !== null) return;
    const seat = game.position.turn;
    setConfirming(false);
    if (applyRequest(request)) {
      setTimeoutNotice(null);
      setDrawNotice(null);
      setTimeouts((counts) => (counts[seat] === 0 ? counts : { ...counts, [seat]: 0 }));
    }
  };

  const handleSelect = () => {
    triggerHaptic('select');
    if (!settings.muted) playCue?.('select');
  };

  const handleTimeout = () => {
    if (isOver || drawOffer !== null || turnSeconds === 0 || (human !== undefined && game.position.turn !== human)) return;
    const seat = game.position.turn;
    const count = timeouts[seat] + 1;
    if (count >= MAX_CONSECUTIVE_TIMEOUTS) {
      const result: MatchResult = { winner: opponentOf(seat), reason: 'timeout' };
      setOverrideResult(result);
      setTimeoutNotice(null);
      const endCue = endCueFor(result, human);
      triggerHaptic(endCue);
      if (!settings.muted) playCue?.(endCue);
      return;
    }
    const auto = pickAutoDarkRequest(game);
    if (!auto) return;
    if (applyRequest(auto)) {
      setTimeouts((counts) => ({ ...counts, [seat]: count }));
      setTimeoutNotice(`超時，系統代走（第 ${count}/${MAX_CONSECUTIVE_TIMEOUTS} 次）`);
    }
  };

  const isHumanTurn = !isOver && (human === undefined || activeSeat === human);
  const secondsLeft = useTurnCountdown({
    enabled: !isOver && drawOffer === null && turnSeconds > 0,
    turnKey: `${gameId}-${game.history.length}-${turnSeconds}`,
    seconds: turnSeconds > 0 ? turnSeconds : TURN_SECONDS,
    onTimeout: handleTimeout,
  });
  const isLow = isHumanTurn && drawOffer === null && turnSeconds > 0 && secondsLeft <= URGENT_SECONDS;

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
    saveDarkSession(sessionKey, {
      deal: table.deal,
      moves: recordDark(game),
      human,
      level: opponent?.level,
      turnSeconds,
    });
  }, [sessionKey, isOver, table.deal, game, human, opponent?.level, turnSeconds, savedResume]);

  useEffect(() => {
    if (!opponent || !activeResult || recordedGameIdRef.current === gameId) return;
    recordedGameIdRef.current = gameId;
    const outcome = activeResult.winner === null ? 'draw' : activeResult.winner === opponent.human ? 'win' : 'loss';
    recordLocalResult('dark', opponent.level, outcome);
  }, [opponent, activeResult, gameId]);

  const gameForComputer = isOver ? { ...game, result: game.result ?? { winner: null, reason: 'idle-limit' as const } } : game;
  const { hasFailed, hint, isHinting, requestHint } = useComputer(opponent, gameForComputer, applyRequest, {
    assessSituation: assessDarkSituation,
    telegraphSquare: (request) => (request.kind === 'move' ? request.from : null),
    onTelegraph: (square) => {
      setTelegraphed(square === null ? null : { square, ply: game.history.length });
      if (square !== null && !settings.muted) playCue?.('select');
    },
  });

  const lastDeclined = drawDeclinedAt[activeSeat];
  const isOnDrawCooldown = lastDeclined !== null && game.history.length - lastDeclined < DRAW_OFFER_COOLDOWN_PLIES;
  const cannotOfferDraw =
    isOver
    || drawOffer !== null
    || game.history.length < 2
    || (human !== undefined && activeSeat !== human)
    || isOnDrawCooldown;

  const requestDraw = () => {
    if (cannotOfferDraw) return;
    setConfirming(false);
    setDrawNotice(null);
    setTimeoutNotice(null);
    setDrawOffer({ from: activeSeat, pendingAi: opponent !== undefined });
  };

  const answerLocalDraw = (accepted: boolean) => {
    if (!drawOffer || drawOffer.pendingAi) return;
    if (accepted) {
      const result: MatchResult = { winner: null, reason: 'agreement' };
      setDrawOffer(null);
      setOverrideResult(result);
      setDrawNotice(null);
      const endCue = endCueFor(result, human);
      triggerHaptic(endCue);
      if (!settings.muted) playCue?.(endCue);
      return;
    }
    setDrawDeclinedAt((prev) => ({ ...prev, [drawOffer.from]: game.history.length }));
    setDrawOffer(null);
    setDrawNotice('對方不同意和棋');
  };

  const replyToAiDraw = useEffectEvent(() => {
    if (!opponent || !drawOffer?.pendingAi) return;
    if (shouldAcceptDarkDraw(game, opponentOf(opponent.human), opponent.level)) {
      const result: MatchResult = { winner: null, reason: 'agreement' };
      setDrawOffer(null);
      setOverrideResult(result);
      setDrawNotice(null);
      const endCue = endCueFor(result, human);
      triggerHaptic(endCue);
      if (!settings.muted) playCue?.(endCue);
      return;
    }
    setDrawDeclinedAt((prev) => ({ ...prev, [opponent.human]: game.history.length }));
    setDrawOffer(null);
    setDrawNotice('電腦不同意和棋');
  });

  const isPendingAiDraw = drawOffer?.pendingAi === true && opponent !== undefined;
  useEffect(() => {
    if (!isPendingAiDraw) return;
    const timer = setTimeout(() => {
      replyToAiDraw();
    }, AI_DRAW_REPLY_MS);
    return () => clearTimeout(timer);
  }, [isPendingAiDraw]);

  const restart = () => {
    if (sessionKey) clearSession(sessionKey);
    setGameId((id) => id + 1);
    setTable({ game: createDarkGame(), deal: deal() });
    setSavedResume(null);
    setOverrideResult(null);
    setTimeouts({ red: 0, black: 0 });
    setTimeoutNotice(null);
    setDrawOffer(null);
    setDrawNotice(null);
    setDrawDeclinedAt({ red: null, black: null });
    setTelegraphed(null);
    setConfirming(false);
  };
  const resumeLocal = () => {
    if (!savedResume) return;
    setGameId((id) => id + 1);
    setTable({ game: savedResume.game, deal: savedResume.deal });
    setTurnSeconds(savedResume.turnSeconds);
    setSavedResume(null);
  };
  const dismissResume = () => {
    clearSession('dark-local');
    setSavedResume(null);
  };
  const requestRestart = () => {
    if (isOver || game.history.length === 0) restart();
    else setConfirming(true);
  };

  const player = (seat: Side, align: 'left' | 'right') => {
    const isActive = !isOver && game.position.turn === seat;
    const outcome = activeResult && (activeResult.winner === null ? '和棋' : activeResult.winner === seat ? '勝' : '負');
    const color = colorIn(played, seat);
    const who = !opponent ? SEAT_NAMES[seat] : seat === human ? '你' : `電腦（${opponent.levelName}）`;
    return (
      <PlayerBar
        side={seat}
        color={color}
        name={color ? `${who}，${SIDE_NAMES[color]}` : who}
        note={outcome ?? (isActive ? '請走棋' : '等待對方')}
        isActive={isActive}
        isUrgent={isActive && isLow}
        align={align}
      />
    );
  };

  const isLeftTurn = !isOver && game.position.turn === bottomSeat;
  const isRightTurn = !isOver && game.position.turn === topSeat;
  const note = darkNote(played);
  const turnText = statusText(played, activeResult, human);
  const hintText = !isOver && isHumanTurn && hint
    ? `建議：${hint.kind === 'flip' ? `翻開 ${formatDarkSquare(hint.square)}` : `${formatDarkSquare(hint.from)} → ${formatDarkSquare(hint.to)}`}`
    : null;
  const visibleStatus = drawOffer !== null
    ? drawOffer.pendingAi ? '已向電腦求和，等待回覆…' : `${seatName(played, drawOffer.from)}提出求和，等待對方回應`
    : activeResult
      ? turnText
      : [timeoutNotice ?? drawNotice ?? hintText ?? turnText, note].filter(Boolean).join(' · ');
  const isStatusUrgent = isOver || Boolean(timeoutNotice) || Boolean(drawNotice) || drawOffer !== null || isDarkDrawNear(played);

  return (
    <main className="match match-dark match-dark-play">
      <h1 className="visually-hidden">暗棋</h1>
      <header className="dark-hud">
        {player(bottomSeat, 'left')}
        <div className={isLow ? 'turn-medallion is-urgent' : 'turn-medallion'}>
          <span className={isLeftTurn ? 'turn-arrow is-active' : 'turn-arrow'} aria-hidden="true">
            <svg className="turn-arrow-icon" viewBox="0 0 12 14" aria-hidden="true">
              <path d="M10 1L2 7l8 6z" fill="currentColor" />
            </svg>
          </span>
          <div className="turn-shield">
            <span className="turn-label">{isOver ? '終局' : turnSeconds === 0 ? '回合' : '倒數'}</span>
            <span className="turn-seconds" role="timer" aria-label={turnSeconds === 0 ? '不限時' : '剩餘秒數'}>
              {isOver ? '0' : turnSeconds === 0 ? '∞' : secondsLeft}
            </span>
          </div>
          <span className={isRightTurn ? 'turn-arrow is-active' : 'turn-arrow'} aria-hidden="true">
            <svg className="turn-arrow-icon" viewBox="0 0 12 14" aria-hidden="true">
              <path d="M2 1l8 6-8 6z" fill="currentColor" />
            </svg>
          </span>
        </div>
        {player(topSeat, 'right')}
      </header>
      <DarkBoard
        game={game}
        controls={drawOffer !== null ? [] : human === undefined ? BOTH_SIDES_AND_SEATS : [human]}
        leftColor={colorIn(played, bottomSeat)}
        telegraphedSquare={telegraphedSquare}
        hintSquares={!isOver && isHumanTurn && hint ? (hint.kind === 'flip' ? [hint.square] : [hint.from, hint.to]) : []}
        announcement={activeResult && headlineOf(played, activeResult)}
        resultDetail={activeResult ? resultReason(activeResult) : null}
        isOver={isOver}
        confirmMoves={settings.confirmMoves}
        onRequest={handleManualRequest}
        onSelect={handleSelect}
      />
      <footer className="dark-footer">
        <div className="dark-status-group">
          <p role="status" className={isStatusUrgent ? 'dark-status is-urgent' : 'dark-status'}>
            <span className="visually-hidden">{latestMove(played)}</span>
            {visibleStatus}
          </p>
          {savedResume && game.history.length === 0 && (
            <div className="resume-banner resume-banner-inline">
              <button type="button" className="is-primary" onClick={resumeLocal}>繼續上次對局</button>
              <button type="button" onClick={dismissResume}>忽略</button>
            </div>
          )}
          {hasFailed && <p role="alert" className="notice">電腦無法思考。請檢查網路，再重新整理頁面開始新的一局。</p>}
        </div>
        <div className="actions">
          {confirming ? (
            <>
              <button type="button" className="is-primary" onClick={restart}>放棄並重新開始</button>
              <button type="button" onClick={() => setConfirming(false)}>繼續這局</button>
            </>
          ) : drawOffer !== null && !drawOffer.pendingAi ? (
            <>
              <button type="button" className="is-primary" onClick={() => answerLocalDraw(true)}>同意和棋</button>
              <button type="button" onClick={() => answerLocalDraw(false)}>拒絕</button>
            </>
          ) : (
            <>
              {opponent && !isOver && (
                <button type="button" disabled={!isHumanTurn || drawOffer !== null || isHinting} onClick={requestHint}>
                  {isHinting ? '思考中' : '提示'}
                </button>
              )}
              {!isOver && <button type="button" disabled={cannotOfferDraw} onClick={requestDraw}>求和</button>}
              <button type="button" className={isOver ? 'is-primary' : undefined} onClick={requestRestart}>
                {isOver ? '再來一局' : '新對局'}
              </button>
              <SettingsButtons settings={settings} canTurn={false} />
              <button type="button" onClick={() => setInfoOpen(true)}>記牌</button>
              <Link to="/" className="button">回大廳</Link>
            </>
          )}
        </div>
      </footer>
      <GameInfoDialog
        open={infoOpen}
        onClose={() => setInfoOpen(false)}
        variant="dark"
        darkGame={game}
        settings={settings}
        turnSeconds={turnSeconds}
        onTurnSecondsChange={setTurnSeconds}
      />
    </main>
  );
}
