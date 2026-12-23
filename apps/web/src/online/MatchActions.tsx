import type { OfferKind, RoomSnapshot } from '@xiangqi/protocol';
import { opponentOf } from '@xiangqi/rules';
import { useState } from 'react';
import { Link } from '../router.tsx';
import type { RoomClient } from './roomClient.ts';

const CONSENT: Readonly<Record<OfferKind, string>> = {
  draw: '同意和棋', undo: '同意悔棋', rematch: '同意再來一局',
};

interface MatchActionsProps {
  readonly client: RoomClient;
  readonly room: RoomSnapshot;
}

function PlayingActions({ client, room }: MatchActionsProps) {
  const [resigning, setResigning] = useState(false);
  if (resigning) {
    return (
      <>
        <button type="button" className="is-primary" onClick={() => void client.resign()}>確定認輸</button>
        <button type="button" onClick={() => setResigning(false)}>繼續下棋</button>
      </>
    );
  }
  const cannotAsk = room.offer !== null || room.declined !== null;
  return (
    <>
      {!room.ranked && room.variant !== 'dark' && (
        <button type="button" disabled={cannotAsk} onClick={() => void client.offer('undo')}>悔棋</button>
      )}
      <button type="button" disabled={cannotAsk} onClick={() => void client.offer('draw')}>求和</button>
      <button type="button" onClick={() => setResigning(true)}>認輸</button>
    </>
  );
}

/** The buttons that depend on the state of the match. */
export function MatchActions({ client, room }: MatchActionsProps) {
  const { offer, you } = room;
  if (offer && offer.from !== you) {
    return (
      <>
        <button type="button" className="is-primary" onClick={() => void client.answer(offer.id, true)}>
          {CONSENT[offer.kind]}
        </button>
        <button type="button" onClick={() => void client.answer(offer.id, false)}>拒絕</button>
      </>
    );
  }
  if (room.status === 'playing') return <PlayingActions client={client} room={room} />;

  const review = room.moves.length > 0 && <Link to={`/match/${room.matchId}`} className="button">復盤</Link>;
  if (room.ranked) {
    return (
      <>
        <Link to="/ranked" className="button is-primary">再配對一場</Link>
        {review}
      </>
    );
  }

  const isOpponentGone = room.players[opponentOf(you)]?.absentUntil != null;
  return (
    <>
    <button
      type="button"
      className="is-primary"
      disabled={offer !== null || room.declined === 'rematch' || isOpponentGone}
      onClick={() => void client.offer('rematch')}
    >
      再來一局
    </button>
    {review}
    </>
  );
}
