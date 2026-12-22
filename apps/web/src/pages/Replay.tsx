import type { MatchDetail } from '@xiangqi/protocol';
import { currentFen, opponentOf, replayGame, START_FEN, toPgn, undoMoves, type Side } from '@xiangqi/rules';
import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { Board } from '../board/Board.tsx';
import { SettingsButtons, useBoardSettings } from '../boardSettings.tsx';
import { resultHeadline, resultReason, signed } from '../labels.ts';
import { MoveList } from '../MoveList.tsx';
import type { Connection } from '../online/connection.ts';
import { errorMessage } from '../online/errors.ts';
import { useRequest } from '../online/useRequest.ts';
import { PlayerBar } from '../PlayerBar.tsx';
import { Link } from '../router.tsx';
import { cueFor, type Cue } from '../sound/cues.ts';

const AUTOPLAY_MS = 1_200;

type PlayCue = ((cue: Cue) => void) | undefined;

function ReplayPlayer({ match, side }: { match: MatchDetail; side: Side }) {
  const { name, rating, change } = match[side];
  const { winner } = match.result;
  const outcome = winner === null ? '和棋' : winner === side ? '勝' : '負';
  const ratingNote = match.ranked ? `，積分 ${rating}${change === null ? '' : `（${signed(change)}）`}` : '';
  return (
    <PlayerBar
      side={side}
      name={`${name}${match.you === side ? '（你）' : ''}`}
      note={outcome + ratingNote}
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
  const isPlaying = autoplay && step < total;
  const go = (to: number) => {
    setAutoplay(false);
    setStep(Math.min(total, Math.max(0, to)));
  };

  const handleKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === 'ArrowLeft') go(step - 1);
    if (event.key === 'ArrowRight') go(step + 1);
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => handleKey(event);
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = setInterval(() => setStep((shown) => Math.min(total, shown + 1)), AUTOPLAY_MS);
    return () => clearInterval(timer);
  }, [isPlaying, total]);

  const togglePlay = () => {
    if (!isPlaying && step === total) setStep(0);
    setAutoplay(!isPlaying);
  };
  return { step, isPlaying, go, togglePlay };
}

function ReplayBoard({ match, playCue }: { match: MatchDetail; playCue: PlayCue }) {
  const full = useMemo(() => replayGame(START_FEN, match.moves), [match]);
  const total = full.history.length;
  const { step, isPlaying, go, togglePlay } = useStep(total);
  const settings = useBoardSettings();
  const [copiedStep, setCopiedStep] = useState<number | null>(null);
  const game = useMemo(() => undoMoves(full, total - step), [full, total, step]);
  const { result } = match;

  const cue = isPlaying && !settings.muted ? cueFor(game) : null;
  useEffect(() => {
    if (cue) playCue?.(cue);
  }, [cue, step, playCue]);

  const bottomSide: Side = (match.you === 'black') !== settings.turned ? 'black' : 'red';
  const isAtEnd = step === total;
  const savePgn = () => {
    const headers = { red: match.red.name, black: match.black.name, date: new Date(match.endedAt), winner: result.winner };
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
    <main className="match">
      <h1><Link to="/">象棋</Link></h1>
      <ReplayPlayer match={match} side={opponentOf(bottomSide)} />
      <Board
        game={game}
        flipped={bottomSide === 'black'}
        controls={[]}
        announcement={isAtEnd ? resultHeadline(result) : null}
        isOver={isAtEnd}
        onMove={() => {}}
      />
      <ReplayPlayer match={match} side={bottomSide} />
      <section className="record" aria-label="對局紀錄">
        <p role="status" className="status">
          {`第 ${step} 步，共 ${total} 步`}{isAtEnd && `。${resultHeadline(result)}，${resultReason(result)}`}
        </p>
        <MoveList history={full.history} current={step} onSelect={go} />
      </section>
      <div className="actions">
        <button type="button" disabled={step === 0} onClick={() => go(0)}>開局</button>
        <button type="button" disabled={step === 0} onClick={() => go(step - 1)}>上一步</button>
        <button type="button" disabled={isAtEnd} onClick={() => go(step + 1)}>下一步</button>
        <button type="button" disabled={isAtEnd} onClick={() => go(total)}>終局</button>
        <button type="button" className="is-primary" onClick={togglePlay}>{isPlaying ? '暫停' : '自動播放'}</button>
        <button type="button" onClick={savePgn}>下載 PGN</button>
        <button type="button" onClick={() => void copyFen()}>{copiedStep === step ? '已複製 FEN' : '複製 FEN'}</button>
        <SettingsButtons settings={settings} canMove={false} />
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
