import { phraseText, WATCHER_PHRASES, type WatcherPhrase, type WatchSnapshot } from '@xiangqi/protocol';
import { opponentOf, type Side } from '@xiangqi/rules';
import { useEffect, useState } from 'react';
import { PlayedBoard } from '../board/PlayedBoard.tsx';
import { SettingsButtons, useBoardSettings, useStoredFlag } from '../boardSettings.tsx';
import { resultReason } from '../labels.ts';
import { MoveList } from '../MoveList.tsx';
import type { Connection, RequestError } from '../online/connection.ts';
import { errorMessage } from '../online/errors.ts';
import { OnlinePlayer } from '../online/OnlinePlayer.tsx';
import { reveal } from '../online/reveal.ts';
import { RETRY_MS, TEMPORARY } from '../online/roomClient.ts';
import { useMatchSounds, type PlayCue } from '../online/useMatchSounds.ts';
import { useNow } from '../online/useNow.ts';
import { usePhrases, type Heard } from '../online/usePhrases.ts';
import {
  colorIn, darkNote, GAME_NAMES, headlineOf, isInCheck, latestMove, seatName, syncPlayed, type Played,
} from '../played.ts';
import { Link, navigate } from '../router.tsx';

const BARRAGE_MS = 8_000;
const BARRAGE_LANES = 4;
const MAX_BARRAGE = 12;

interface Watched {
  readonly room: WatchSnapshot;
  readonly played: Played;
  readonly clockOffset: number;
}

function useWatchedRoom(connection: Connection, code: string) {
  const [watched, setWatched] = useState<Watched | null>(null);
  const [online, setOnline] = useState(true);
  const [error, setError] = useState<RequestError | 'closed' | null>(null);

  useEffect(() => {
    let isOpen = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const receive = (room: WatchSnapshot) => {
      if (room.code !== code) return;
      setWatched((known) => ({
        room, played: syncPlayed(known?.played ?? null, room), clockOffset: room.serverNow - Date.now(),
      }));
    };
    const join = async () => {
      const reply = await connection.request('watch:join', { code });
      if (!isOpen) return;
      if (reply.ok) {
        setError(null);
        receive(reply.room);
      }
      else if (reply.error === 'is-playing') navigate(`/room/${code}`, { replace: true });
      else if (reply.error === 'timeout' || TEMPORARY.has(reply.error)) retry = setTimeout(() => void join(), RETRY_MS);
      else setError(reply.error);
    };
    const unsubscribe = connection.subscribe({
      onConnect: () => {
        setOnline(true);
        void join();
      },
      onDisconnect: () => setOnline(false),
      onWatch: receive,
      onWatchers: (counted, watchers) => {
        if (counted === code) setWatched((known) => known && { ...known, room: { ...known.room, watchers } });
      },
      onClosed: (closed) => {
        if (closed === code) setError('closed');
      },
    });
    return () => {
      isOpen = false;
      clearTimeout(retry);
      unsubscribe();
      void connection.request('watch:leave', { code });
    };
  }, [connection, code]);
  return { watched, online, error };
}

/** Phrases drifting across the board, spread over a few lanes so that they do not cover each other. */
function Barrage({ heard, played }: { heard: readonly Heard[]; played: Played }) {
  return (
    <div className="barrage">
      {heard.slice(-MAX_BARRAGE).map(({ id, from, phrase }) => (
        <span key={id} className={`barrage-${from === 'watcher' ? from : colorIn(played, from) ?? from}`} style={{ top: `${((id % BARRAGE_LANES) * 100) / BARRAGE_LANES}%` }}>
          {from === 'watcher' ? phraseText(phrase) : `${seatName(played, from)}：${phraseText(phrase)}`}
        </span>
      ))}
    </div>
  );
}

function statusText({ room, played }: Watched, online: boolean): string {
  if (!online) return '連線中斷，正在重新連線…';
  if (room.result) return `${headlineOf(played, room.result)}，${resultReason(room.result)}`;
  return `${isInCheck(played) ? '將軍！' : ''}輪到${seatName(played, played.game.position.turn)}`;
}

interface WatchProps {
  readonly connection: Connection;
  readonly code: string;
  readonly playCue: PlayCue;
}

export function Watch({ connection, code, playCue }: WatchProps) {
  const { watched, online, error } = useWatchedRoom(connection, code);
  const { heard, say, error: phraseError } = usePhrases(connection, code, BARRAGE_MS);
  const settings = useBoardSettings();
  const [isBarrageOff, toggleBarrage] = useStoredFlag('xiangqi-no-barrage');
  const now = useNow(watched?.room.status === 'playing');
  const [isPhrasesOpen, setIsPhrasesOpen] = useState(false);
  const game = watched?.played.game ?? null;
  const isOver = watched?.room.status === 'finished';
  useMatchSounds(game, isOver, settings.muted ? undefined : playCue);

  if (error || !watched) {
    const text = error === 'closed' ? '這個房間已經關閉。' : error ? errorMessage(error) : '連線中，通常只需要幾秒。';
    return (
      <main className="page">
        <h1>{error ? '無法觀戰' : '正在開啟對局'}</h1>
        <p>{text}</p>
        <div className="actions"><Link to="/watch" className="button is-primary">看其他對局</Link></div>
      </main>
    );
  }

  const { room, played } = watched;
  const isDark = room.variant === 'dark';
  const bottomSide: Side = settings.turned && !isDark ? 'black' : 'red';
  const inCheck = !isOver && isInCheck(played);
  const note = darkNote(played);
  const serverNow = now + watched.clockOffset;
  return (
    <main className={isDark ? 'match match-watch match-dark' : 'match match-watch'}>
      <h1><Link to="/">{GAME_NAMES[room.variant]}</Link></h1>
      <OnlinePlayer room={room} side={opponentOf(bottomSide)} color={colorIn(played, opponentOf(bottomSide))} serverNow={serverNow} />
      <div className="board-frame">
        <PlayedBoard
          played={played}
          flipped={settings.turned}
          bottomColor={colorIn(played, bottomSide)}
          controls={[]}
          announcement={room.result ? headlineOf(played, room.result) : inCheck ? '將軍' : null}
          isOver={isOver}
        />
        {!isBarrageOff && <Barrage heard={heard} played={played} />}
      </div>
      <OnlinePlayer room={room} side={bottomSide} color={colorIn(played, bottomSide)} serverNow={serverNow} />
      <section className="record" aria-label="對局紀錄">
        <p role="status" className={isOver || inCheck ? 'status is-urgent' : 'status'}>
          <span className="visually-hidden">{latestMove(played)}</span>
          {statusText(watched, online)}
          {!isOver && note && <span className="status-note">{note}</span>}
        </p>
        <p className="player-note">{room.watchers} 人觀戰。留言只有觀眾看得到。</p>
        {phraseError && <p role="alert" className="notice">{errorMessage(phraseError)}</p>}
        <MoveList history={played.game.history} {...(isDark && { hint: '等待先手翻開第一枚棋子。' })} />
      </section>
      <div className="actions">
        {/* Phones have no room for every phrase, so there they open from this button. */}
        <button
          type="button"
          className="phrase-toggle"
          aria-expanded={isPhrasesOpen}
          onClick={() => setIsPhrasesOpen(!isPhrasesOpen)}
        >
          發彈幕
        </button>
        <div
          ref={isPhrasesOpen ? reveal : undefined}
          className={isPhrasesOpen ? 'watch-phrases phrases' : 'watch-phrases'}
          role="group"
          aria-label="快捷用語"
        >
          {(Object.keys(WATCHER_PHRASES) as WatcherPhrase[]).map((phrase) => (
            <button
              key={phrase}
              type="button"
              onClick={() => {
                setIsPhrasesOpen(false);
                void say(phrase);
              }}
            >
              {WATCHER_PHRASES[phrase]}
            </button>
          ))}
        </div>
        <SettingsButtons settings={settings} canMove={false} canTurn={!isDark} />
        <button type="button" onClick={toggleBarrage}>{isBarrageOff ? '開啟彈幕' : '關閉彈幕'}</button>
      </div>
    </main>
  );
}
