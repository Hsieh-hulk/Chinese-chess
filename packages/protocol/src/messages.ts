import type { GameResult, Side } from '@xiangqi/rules';
import type { z } from 'zod';
import type { Clock, TimeControl } from './clock.ts';
import type { clientMessages } from './validation.ts';

export type ClientMessageName = keyof typeof clientMessages;
export type ClientPayload<Name extends ClientMessageName> = z.infer<(typeof clientMessages)[Name]>;

export type OfferKind = ClientPayload<'game:offer'>['kind'];

export interface Offer {
  /** An answer names the offer it is about, in case another has taken its place. */
  readonly id: number;
  readonly kind: OfferKind;
  readonly from: Side;
}

export type ErrorCode =
  | 'bad-request'
  | 'too-many-requests'
  | 'server-error'
  | 'room-not-found'
  | 'room-full'
  | 'not-in-room'
  | 'too-many-games'
  | 'not-playing'
  | 'not-finished'
  | 'not-your-turn'
  | 'illegal-move'
  | 'out-of-date'
  | 'offer-pending'
  | 'offer-declined'
  | 'rematch-declined'
  | 'no-offer'
  | 'nothing-to-undo';

export interface MatchResult {
  readonly winner: Side | null;
  readonly reason: GameResult['reason'] | 'timeout' | 'resign' | 'agreement' | 'abandoned';
}

export interface PlayerView {
  readonly name: string;
  /** Server time at which an absent player loses; null while connected. */
  readonly absentUntil: number | null;
}

/** The complete state of a room as one player sees it. */
export interface RoomSnapshot {
  readonly code: string;
  readonly status: 'waiting' | 'playing' | 'finished';
  readonly you: Side;
  readonly players: Readonly<Record<Side, PlayerView | null>>;
  readonly control: TimeControl;
  readonly clocks: Readonly<Record<Side, Clock>>;
  readonly turnStartedAt: number;
  readonly serverNow: number;
  readonly moves: readonly string[];
  readonly offer: Offer | null;
  /** What the opponent has just refused this player, if anything. */
  readonly declined: OfferKind | null;
  readonly result: MatchResult | null;
  /** Highest `clientSeq` handled for this player. */
  readonly lastSeq: number;
}

export type Reply<T = object> = ({ readonly ok: true } & T) | { readonly ok: false; readonly error: ErrorCode };

export interface ReplyData {
  'room:create': { readonly code: string };
  'room:join': { readonly room: RoomSnapshot };
  'room:leave': object;
  'game:move': object;
  'game:resign': object;
  'game:offer': object;
  'game:answer': object;
}

export type ClientToServerEvents = {
  [Name in ClientMessageName]: (payload: ClientPayload<Name>, reply: (reply: Reply<ReplyData[Name]>) => void) => void;
};

export interface ServerToClientEvents {
  /** Issued on connection; the client stores the token and presents it next time. */
  session: (session: { readonly token: string; readonly name: string }) => void;
  'room:state': (room: RoomSnapshot) => void;
  'room:closed': (room: { readonly code: string }) => void;
}
