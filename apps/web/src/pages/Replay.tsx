import type { MatchDetail } from '@xiangqi/protocol';
import { currentFen, opponentOf, toPgn, type Game, type Side } from '@xiangqi/rules';
import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { PlayedBoard } from '../board/PlayedBoard.tsx';
import { SettingsButtons, useBoardSettings } from '../boardSettings.tsx';
import { resultReason, SIDE_NAMES, signed } from '../labels.ts';
import { MoveList } from '../MoveList.tsx';
import type { Connection } from '../online/connection.ts';
import { errorMessage } from '../online/errors.ts';
import { useRequest } from '../online/useRequest.ts';
import { colorIn, GAME_NAMES, headlineOf, rewind, syncPlayed, type Played } from '../played.ts';
import { PlayerBar } from '../PlayerBar.tsx';
import { Link } from '../router.tsx';
import { cueFor, type Cue } from '../sound/cues.ts';

const SPEED_OPTIONS = [1, 2, 0.5] as const;
type PlaybackSpeed = (typeof SPEED_OPTIONS)[number];
const SPEED_MS: Readonly<Record<PlaybackSpeed, number>> = {
  1: 1_200,
  2: 600,
  0.5: 2_000,
};

type PlayCue = ((cue: Cue) => void) | undefined;

function ReplayPlayer({ match, played, side }: { match: MatchDetail; played: Played; side: Side }) {
  const { name, rating, change } = match[side];
  const { winner } = match.result;
  const outcome = winner === null ? '和棋' : winner === side ? '勝' : '負';
  const ratingNote = match.ranked ? `，積分 ${rating}${change === null ? '' : `（${signed(change)}）`}` : '';
  const color = colorIn(played, side);
  const colorNote = match.variant === 'dark' && color ? `${SIDE_NAMES[color]}，` : '';
  return (
    <PlayerBar
      side={side}
      color={color}
      name={`${name}${match.you === side ? '（你）' : ''}`}
      note={colorNote + outcome + ratingNote}
      isActive={false}
    />
  );
}

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/x-chess-pgn' }));
  const anchor = Object.assign(document.createElement('a'), { href: url, download: name });
  anchor.click();
  URL.revokeObjectURL(url);
}

/** Position within the game, moved by buttons, arrow keys or by itself. */
function useStep(total: number) {
  const [step, setStep] = useState(total);
  const [autoplay, setAutoplay] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const isPlaying = autoplay && step < total;
  const go = (to: number) => {
    setAutoplay(false);
    setStep(Math.min(total, Math.max(0, to)));
  };

  const togglePlay = () => {
    if (!isPlaying && step === total) setStep(0);
    setAutoplay(!isPlaying);
  };

  const cycleSpeed = () => {
    const index = SPEED_OPTIONS.indexOf(speed);
    setSpeed(SPEED_OPTIONS[(index + 1) % SPEED_OPTIONS.length]!);
  };

  const handleKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === 'ArrowLeft') go(step - 1);
    else if (event.key === 'ArrowRight') go(step + 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(total);
    else if (event.key === ' ') {
      const target = event.target;
      if (target instanceof HTMLElement && ['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) {
        return;
      }
      event.preventDefault();
      togglePlay();
    }
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => handleKey(event);
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = setInterval(() => setStep((shown) => Math.min(total, shown + 1)), SPEED_MS[speed]);
    return () => clearInterval(timer);
  }, [isPlaying, total, speed]);

  return { step, isPlaying, speed, go, togglePlay, cycleSpeed };
}

/** Ways to take a xiangqi game elsewhere. Dark chess has no common format for it. */
function ExportButtons({ match, full, game, step }: { match: MatchDetail; full: Game; game: Game; step: number }) {
  const [copiedStep, setCopiedStep] = useState<number | null>(null);
  const savePgn = () => {
    const headers = {
      red: match.red.name, black: match.black.name, date: new Date(match.endedAt), winner: match.result.winner,
    };
    download(`xiangqi-${match.id.slice(0, 8)}.pgn`, toPgn(full, headers));
  };
  const copyFen = async () => {
    try {
      await navigator.clipboard.writeText(currentFen(game));
      setCopiedStep(step);
    } catch (error) {
      console.warn('Cannot use the clipboard', error);
      window.prompt('請手動複製局面', currentFen(game));
    }
  };
  return (
    <>
      <button type="button" onClick={savePgn}>下載 PGN</button>
      <button type="button" onClick={() => void copyFen()}>{copiedStep === step ? '已複製 FEN' : '複製 FEN'}</button>
    </>
  );
}

function ReplayBoard({ match, playCue }: { match: MatchDetail; playCue: PlayCue }) {
  const full = useMemo(() => syncPlayed(null, match), [match]);
  const total = full.game.history.length;
  const { step, isPlaying, speed, go, togglePlay, cycleSpeed } = useStep(total);
  const settings = useBoardSettings();
  const played = useMemo(() => rewind(full, step), [full, step]);
  const { result } = match;
  const isDark = match.variant === 'dark';
  const headline = headlineOf(full, result);

  const cue = isPlaying && !settings.muted ? cueFor(played.game) : null;
  useEffect(() => {
    if (cue) playCue?.(cue);
  }, [cue, step, playCue]);

  const bottomSide: Side = (match.you === 'black') !== (settings.turned && !isDark) ? 'black' : 'red';
  const isAtEnd = step === total;

  return (
    <main className={isDark ? 'match match-dark' : 'match'}>
      <h1><Link to="/">{GAME_NAMES[match.variant]}</Link></h1>
      <ReplayPlayer match={match} played={full} side={opponentOf(bottomSide)} />
      <PlayedBoard
        played={played}
        flipped={bottomSide === 'black'}
        bottomColor={colorIn(full, bottomSide)}
        controls={[]}
        announcement={isAtEnd ? headline : null}
        resultDetail={isAtEnd ? resultReason(result) : null}
        isOver={isAtEnd}
      />
      <ReplayPlayer match={match} played={full} side={bottomSide} />
      <section className="record" aria-label="對局紀錄">
        <p role="status" className="status">
          {`第 ${step} 步，共 ${total} 步`}{isAtEnd && `。${headline}，${resultReason(result)}`}
        </p>
        <MoveList history={full.game.history} current={step} onSelect={go} />
      </section>
      <div className="actions">
        <button type="button" disabled={step === 0} onClick={() => go(0)}>開局</button>
        <button type="button" disabled={step === 0} onClick={() => go(step - 1)}>上一步</button>
        <button type="button" disabled={isAtEnd} onClick={() => go(step + 1)}>下一步</button>
        <button type="button" disabled={isAtEnd} onClick={() => go(total)}>終局</button>
        <button type="button" className="is-primary" onClick={togglePlay}>{isPlaying ? '暫停' : '自動播放'}</button>
        <button type="button" onClick={cycleSpeed}>{`速度 ${speed}×`}</button>
        {full.variant === 'xiangqi' && played.variant === 'xiangqi' && (
          <ExportButtons match={match} full={full.game} game={played.game} step={step} />
        )}
        <SettingsButtons settings={settings} canMove={false} canTurn={!isDark} />
        <Link to="/" className="button">回大廳</Link>
      </div>
    </main>
  );
}

export function Replay({ connection, id, playCue }: { connection: Connection; id: string; playCue: PlayCue }) {
  const { reply, reload } = useRequest(connection, 'match:get', { id });
  if (reply?.ok) return <ReplayBoard match={reply.match} playCue={playCue} />;
  return (
    <main className="page">
      <h1>{reply ? '無法開啟棋譜' : '正在載入棋譜'}</h1>
      {reply && <p>{errorMessage(reply.error)}</p>}
      <div className="actions">
        {reply && <button type="button" className="is-primary" onClick={reload}>重試</button>}
        <Link to="/me" className="button">我的戰績</Link>
      </div>
    </main>
  );
}
