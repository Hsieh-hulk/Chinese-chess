import { MIN_RATED_PLIES, phraseText, readClock, type OfferKind, type RoomSnapshot } from '@xiangqi/protocol';
import { opponentOf, type Side } from '@xiangqi/rules';
import { useEffect, useState } from 'react';
import { PlayedBoard } from '../board/PlayedBoard.tsx';
import { SettingsButtons, useBoardSettings } from '../boardSettings.tsx';
import { GameInfoDialog } from '../GameInfoDialog.tsx';
import { resultReason, signed } from '../labels.ts';
import { MoveList } from '../MoveList.tsx';
import { anticipate, colorIn, darkNote, GAME_NAMES, headlineOf, isInCheck, latestMove, type Played } from '../played.ts';
import { Link } from '../router.tsx';
import { triggerHaptic } from '../sound/haptics.ts';
import { errorMessage } from './errors.ts';
import { MatchActions } from './MatchActions.tsx';
import { OnlinePlayer } from './OnlinePlayer.tsx';
import type { Connection } from './connection.ts';
import type { RoomClient, RoomState } from './roomClient.ts';
import { PhraseMenu } from './PhraseMenu.tsx';
import { speak } from './speak.ts';
import { useMatchSounds, type PlayCue } from './useMatchSounds.ts';
import { usePhrases } from './usePhrases.ts';
import { useNow } from './useNow.ts';

const PHRASE_MS = 5_000;
const MEDALLION_URGENT_SECONDS = 10;

const INCOMING: Readonly<Record<OfferKind, string>> = {
  draw: '對方求和', undo: '對方想悔棋', rematch: '對方想再來一局',
};
const OUTGOING: Readonly<Record<OfferKind, string>> = {
  draw: '已向對方求和', undo: '已請求悔棋', rematch: '已邀請對方再來一局',
};

const REFUSED: Readonly<Record<OfferKind, string>> = {
  draw: '對方不同意和棋。', undo: '對方不同意悔棋。', rematch: '對方這次不想再來一局。',
};

function statusText(room: RoomSnapshot, played: Played, online: boolean): string {
  if (!online) return '連線中斷，正在重新連線…';
  const isUnrated = room.ranked && room.moves.length < MIN_RATED_PLIES;
  const rating = room.ratingChange
    ? `，積分 ${signed(room.ratingChange[room.you])}`
    : isUnrated ? '，步數太少，不計分' : '';
  const result = room.result && `${headlineOf(played, room.result)}，${resultReason(room.result)}${rating}`;
  if (room.offer) {
    const offer = room.offer.from === room.you
      ? `${OUTGOING[room.offer.kind]}，等待回覆`
      : INCOMING[room.offer.kind];
    return result ? `${result}。${offer}` : offer;
  }
  const refusal = room.declined ? REFUSED[room.declined] : '';
  if (result) return room.declined === 'rematch' ? `${result}。${refusal}` : result;
  const check = isInCheck(played) ? '將軍！' : '';
  return refusal + check + (played.game.position.turn === room.you ? '輪到你走棋' : '等待對方走棋');
}

interface OnlineMatchProps {
  readonly connection: Connection;
  readonly client: RoomClient;
  readonly state: RoomState;
  readonly room: RoomSnapshot;
  readonly playCue: PlayCue;
}

export function OnlineMatch({ connection, client, state, room, playCue }: OnlineMatchProps) {
  const { you, result } = room;
  const settings = useBoardSettings();
  const [infoOpen, setInfoOpen] = useState(false);
  const serverNow = useNow(room.status === 'playing') + state.clockOffset;

  // Show the own move at once; the server's record replaces it as soon as it arrives.
  const played = state.pending ? anticipate(state.played, state.pending.move) : state.played;
  const { game } = played;
  const isOver = room.status === 'finished' || game.result !== null;
  useMatchSounds(game, isOver, settings.muted ? undefined : playCue, { result, viewer: you });

  const handleSelect = () => {
    triggerHaptic('select');
    if (!settings.muted) playCue?.('select');
  };

  const { heard, say, error: phraseError } = usePhrases(connection, room.code, PHRASE_MS);
  const spoken = heard.at(-1);
  const heardAloud = spoken && spoken.from !== you && !settings.muted ? spoken : undefined;
  useEffect(() => {
    if (heardAloud) speak(phraseText(heardAloud.phrase));
  }, [heardAloud]);

  const isDark = room.variant === 'dark';
  const flipped = (you === 'black') !== (settings.turned && !isDark);
  const bottomSide: Side = flipped ? 'black' : 'red';
  const topSide = opponentOf(bottomSide);
  const canMove = room.status === 'playing' && state.online && !state.pending;
  const inCheck = !isOver && isInCheck(played);
  const title = GAME_NAMES[room.variant];
  const note = darkNote(played);
  const isAsked = room.offer !== null && room.offer.from !== you;
  const isUrgent = !state.online || inCheck || isAsked || result !== null;

  if (isDark) {
    const activeSeat: Side = room.moves.length % 2 === 0 ? 'red' : 'black';
    const reading = readClock(
      room.clocks[activeSeat],
      room.control,
      room.status === 'playing' ? serverNow - room.turnStartedAt : 0,
    );
    const activeSeconds = Math.max(0, Math.ceil(reading.remainingMs / 1000));
    const isMedallionUrgent = !isOver && activeSeconds <= MEDALLION_URGENT_SECONDS;
    const isLeftTurn = !isOver && activeSeat === bottomSide;
    const isRightTurn = !isOver && activeSeat === topSide;
    const statusLine = statusText(room, played, state.online);
    const visibleStatus = [!isOver && note ? `${statusLine} · ${note}` : statusLine].join('');

    return (
      <main className="match match-dark match-dark-play">
        <h1 className="visually-hidden">{title}</h1>
        <header className="dark-hud">
          <OnlinePlayer room={room} you={you} side={bottomSide} color={colorIn(played, bottomSide)} serverNow={serverNow} align="left" />
          <div className={isMedallionUrgent ? 'turn-medallion is-urgent' : 'turn-medallion'}>
            <span className={isLeftTurn ? 'turn-arrow is-active' : 'turn-arrow'} aria-hidden="true">
              <svg className="turn-arrow-icon" viewBox="0 0 12 14" aria-hidden="true">
                <path d="M10 1L2 7l8 6z" fill="currentColor" />
              </svg>
            </span>
            <div className="turn-shield">
              <span className="turn-label">{isOver ? '終局' : reading.phase === 'byoyomi' ? '讀秒' : '倒數'}</span>
              <span className="turn-seconds" role="timer" aria-label="剩餘秒數">{isOver ? '0' : activeSeconds}</span>
            </div>
            <span className={isRightTurn ? 'turn-arrow is-active' : 'turn-arrow'} aria-hidden="true">
              <svg className="turn-arrow-icon" viewBox="0 0 12 14" aria-hidden="true">
                <path d="M2 1l8 6-8 6z" fill="currentColor" />
              </svg>
            </span>
          </div>
          <OnlinePlayer room={room} you={you} side={topSide} color={colorIn(played, topSide)} serverNow={serverNow} align="right" />
        </header>
        <PlayedBoard
          played={played}
          flipped={flipped}
          bottomColor={colorIn(played, bottomSide)}
          controls={canMove ? [you] : []}
          announcement={result ? headlineOf(played, result) : null}
          resultDetail={result ? resultReason(result) : null}
          isOver={isOver}
          confirmMoves={settings.confirmMoves}
          onPlay={(move) => client.playMove(move)}
          onSelect={handleSelect}
        />
        <footer className="dark-footer">
          <div className="dark-status-group">
            <p role="status" className={isUrgent ? 'dark-status is-urgent' : 'dark-status'}>
              <span className="visually-hidden">{latestMove(played)}</span>
              {visibleStatus}
            </p>
            {spoken && <p className="spoken">{spoken.from === you ? '你' : '對方'}：{phraseText(spoken.phrase)}</p>}
            {room.watchers > 0 && <span className="player-note">{room.watchers} 人觀戰</span>}
            {phraseError && <p role="alert" className="notice">{errorMessage(phraseError)}</p>}
            {state.error && <p role="alert" className="notice">{errorMessage(state.error)}</p>}
          </div>
          <div className="actions">
            <MatchActions client={client} room={room} />
            <PhraseMenu onSay={(phrase) => void say(phrase)} />
            <SettingsButtons settings={settings} canMove={room.status === 'playing'} canTurn={false} />
            <button type="button" onClick={() => setInfoOpen(true)}>記牌</button>
            {room.status !== 'playing' && <Link to="/" className="button">回大廳</Link>}
          </div>
        </footer>
        {played.variant === 'dark' && (
          <GameInfoDialog
            open={infoOpen}
            onClose={() => setInfoOpen(false)}
            variant="dark"
            darkGame={played.game}
            settings={settings}
          />
        )}
      </main>
    );
  }

  return (
    <main className="match">
      <h1>{room.status === 'playing' ? title : <Link to="/">{title}</Link>}</h1>
      <OnlinePlayer room={room} you={you} side={topSide} color={colorIn(played, topSide)} serverNow={serverNow} />
      <PlayedBoard
        played={played}
        flipped={flipped}
        bottomColor={colorIn(played, bottomSide)}
        controls={canMove ? [you] : []}
        announcement={result ? headlineOf(played, result) : inCheck ? '將軍' : null}
        resultDetail={result ? resultReason(result) : null}
        isOver={isOver}
        confirmMoves={settings.confirmMoves}
        onPlay={(move) => client.playMove(move)}
        onSelect={handleSelect}
      />
      <OnlinePlayer room={room} you={you} side={bottomSide} color={colorIn(played, bottomSide)} serverNow={serverNow} />
      <section className="record" aria-label="對局紀錄">
        <p role="status" className={isUrgent ? 'status is-urgent' : 'status'}>
          <span className="visually-hidden">{latestMove(played)}</span>
          {statusText(room, played, state.online)}
          {!isOver && note && <span className="status-note">{note}</span>}
        </p>
        {spoken && <p className="spoken">{spoken.from === you ? '你' : '對方'}：{phraseText(spoken.phrase)}</p>}
        {room.watchers > 0 && <p className="player-note">{room.watchers} 人觀戰</p>}
        {phraseError && <p role="alert" className="notice">{errorMessage(phraseError)}</p>}
        {state.error && <p role="alert" className="notice">{errorMessage(state.error)}</p>}
        <MoveList history={game.history} />
      </section>
      <div className="actions">
        <MatchActions client={client} room={room} />
        <PhraseMenu onSay={(phrase) => void say(phrase)} />
        <SettingsButtons settings={settings} canMove={room.status === 'playing'} canTurn />
        <button type="button" onClick={() => setInfoOpen(true)}>設定</button>
        {room.status !== 'playing' && <Link to="/" className="button">回大廳</Link>}
      </div>
      <GameInfoDialog
        open={infoOpen}
        onClose={() => setInfoOpen(false)}
        variant="xiangqi"
        settings={settings}
      />
    </main>
  );
}
