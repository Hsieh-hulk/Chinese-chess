import { MIN_RATED_PLIES, type OfferKind, type RoomSnapshot } from '@xiangqi/protocol';
import { opponentOf, playMove, type Game, type Side } from '@xiangqi/rules';
import { useEffect, useRef } from 'react';
import { Board } from '../board/Board.tsx';
import { SettingsButtons, useBoardSettings } from '../boardSettings.tsx';
import { resultHeadline, resultReason, SIDE_NAMES, signed } from '../labels.ts';
import { MoveList } from '../MoveList.tsx';
import { Link } from '../router.tsx';
import { cueFor, type Cue } from '../sound/cues.ts';
import { errorMessage } from './errors.ts';
import { MatchActions } from './MatchActions.tsx';
import { OnlinePlayer } from './OnlinePlayer.tsx';
import type { RoomClient, RoomState } from './roomClient.ts';
import { useNow } from './useNow.ts';

const INCOMING: Readonly<Record<OfferKind, string>> = {
  draw: '對方求和', undo: '對方想悔棋', rematch: '對方想再來一局',
};
const OUTGOING: Readonly<Record<OfferKind, string>> = {
  draw: '已向對方求和', undo: '已請求悔棋', rematch: '已邀請對方再來一局',
};

const REFUSED: Readonly<Record<OfferKind, string>> = {
  draw: '對方不同意和棋。', undo: '對方不同意悔棋。', rematch: '對方這次不想再來一局。',
};

type PlayCue = ((cue: Cue) => void) | undefined;

/** Plays a sound whenever the game has moved on, whoever caused it. */
function useMatchSounds(game: Game, isOver: boolean, playCue: PlayCue): void {
  const plies = game.history.length;
  const heard = useRef({ plies, isOver });
  useEffect(() => {
    const before = heard.current;
    heard.current = { plies, isOver };
    const cue = plies > before.plies ? cueFor(game) : null;
    if (isOver && !before.isOver) playCue?.('end');
    else if (cue && !isOver) playCue?.(cue);
  }, [game, plies, isOver, playCue]);
}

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
  readonly client: RoomClient;
  readonly state: RoomState;
  readonly room: RoomSnapshot;
  readonly playCue: PlayCue;
}

export function OnlineMatch({ client, state, room, playCue }: OnlineMatchProps) {
  const { you, result } = room;
  const settings = useBoardSettings();
  const serverNow = useNow(room.status === 'playing') + state.clockOffset;

  // Show the own move at once; the server's record replaces it as soon as it arrives.
  const attempt = state.pending && playMove(state.game, state.pending.move);
  const game = attempt?.ok ? attempt.game : state.game;
  const isOver = room.status === 'finished' || game.result !== null;
  useMatchSounds(game, isOver, settings.muted ? undefined : playCue);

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
      <OnlinePlayer room={room} side={opponentOf(bottomSide)} serverNow={serverNow} />
      <Board
        game={game}
        flipped={flipped}
        controls={canMove ? [you] : []}
        announcement={result ? resultHeadline(result) : inCheck ? '將軍' : null}
        isOver={isOver}
        confirmMoves={settings.confirmMoves}
        onMove={(move) => client.playMove(move)}
      />
      <OnlinePlayer room={room} side={bottomSide} serverNow={serverNow} />
      <section className="record" aria-label="對局紀錄">
        <p role="status" className={isUrgent ? 'status is-urgent' : 'status'}>
          {latest && <span className="visually-hidden">{`${SIDE_NAMES[latest.side]}${latest.notation}。`}</span>}
          {statusText(room, game, state.online)}
        </p>
        {state.error && <p role="alert" className="notice">{errorMessage(state.error)}</p>}
        <MoveList history={game.history} />
      </section>
      <div className="actions">
        <MatchActions client={client} room={room} />
        <SettingsButtons settings={settings} canMove={room.status === 'playing'} />
      </div>
    </main>
  );
}
