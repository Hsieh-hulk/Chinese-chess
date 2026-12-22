import { MIN_RATED_PLIES, phraseText, type OfferKind, type RoomSnapshot } from '@xiangqi/protocol';
import { opponentOf, playMove, type Game, type Side } from '@xiangqi/rules';
import { useEffect } from 'react';
import { Board } from '../board/Board.tsx';
import { SettingsButtons, useBoardSettings } from '../boardSettings.tsx';
import { resultHeadline, resultReason, SIDE_NAMES, signed } from '../labels.ts';
import { MoveList } from '../MoveList.tsx';
import { Link } from '../router.tsx';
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

const INCOMING: Readonly<Record<OfferKind, string>> = {
  draw: '對方求和', undo: '對方想悔棋', rematch: '對方想再來一局',
};
const OUTGOING: Readonly<Record<OfferKind, string>> = {
  draw: '已向對方求和', undo: '已請求悔棋', rematch: '已邀請對方再來一局',
};

const REFUSED: Readonly<Record<OfferKind, string>> = {
  draw: '對方不同意和棋。', undo: '對方不同意悔棋。', rematch: '對方這次不想再來一局。',
};

function statusText(room: RoomSnapshot, game: Game, online: boolean): string {
  if (!online) return '連線中斷，正在重新連線…';
  const isUnrated = room.ranked && room.moves.length < MIN_RATED_PLIES;
  const rating = room.ratingChange
    ? `，積分 ${signed(room.ratingChange[room.you])}`
    : isUnrated ? '，步數太少，不計分' : '';
  const result = room.result && `${resultHeadline(room.result)}，${resultReason(room.result)}${rating}`;
  if (room.offer) {
    const offer = room.offer.from === room.you
      ? `${OUTGOING[room.offer.kind]}，等待回覆`
      : INCOMING[room.offer.kind];
    return result ? `${result}。${offer}` : offer;
  }
  const refusal = room.declined ? REFUSED[room.declined] : '';
  if (result) return room.declined === 'rematch' ? `${result}。${refusal}` : result;
  const check = game.history.at(-1)?.check ? '將軍！' : '';
  return refusal + check + (game.position.turn === room.you ? '輪到你走棋' : '等待對方走棋');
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
  const serverNow = useNow(room.status === 'playing') + state.clockOffset;

  // Show the own move at once; the server's record replaces it as soon as it arrives.
  const attempt = state.pending && playMove(state.game, state.pending.move);
  const game = attempt?.ok ? attempt.game : state.game;
  const isOver = room.status === 'finished' || game.result !== null;
  useMatchSounds(game, isOver, settings.muted ? undefined : playCue);

  const { heard, say, error: phraseError } = usePhrases(connection, room.code, PHRASE_MS);
  const spoken = heard.at(-1);
  const heardAloud = spoken && spoken.from !== you && !settings.muted ? spoken : undefined;
  useEffect(() => {
    if (heardAloud) speak(phraseText(heardAloud.phrase));
  }, [heardAloud]);

  const flipped = (you === 'black') !== settings.turned;
  const bottomSide: Side = flipped ? 'black' : 'red';
  const canMove = room.status === 'playing' && state.online && !state.pending;
  const latest = game.history.at(-1);
  const inCheck = !isOver && latest?.check === true;
  const isAsked = room.offer !== null && room.offer.from !== you;
  const isUrgent = !state.online || inCheck || isAsked || result !== null;

  return (
    <main className="match">
      <h1>{room.status === 'playing' ? '象棋' : <Link to="/">象棋</Link>}</h1>
      <OnlinePlayer room={room} you={you} side={opponentOf(bottomSide)} serverNow={serverNow} />
      <Board
        game={game}
        flipped={flipped}
        controls={canMove ? [you] : []}
        announcement={result ? resultHeadline(result) : inCheck ? '將軍' : null}
        isOver={isOver}
        confirmMoves={settings.confirmMoves}
        onMove={(move) => client.playMove(move)}
      />
      <OnlinePlayer room={room} you={you} side={bottomSide} serverNow={serverNow} />
      <section className="record" aria-label="對局紀錄">
        <p role="status" className={isUrgent ? 'status is-urgent' : 'status'}>
          {latest && <span className="visually-hidden">{`${SIDE_NAMES[latest.side]}${latest.notation}。`}</span>}
          {statusText(room, game, state.online)}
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
        <SettingsButtons settings={settings} canMove={room.status === 'playing'} />
      </div>
    </main>
  );
}
