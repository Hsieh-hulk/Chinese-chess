import type { DarkResult, GameResult, Side } from '@xiangqi/rules';
import type { z } from 'zod';
import type { Clock, TimeControl } from './clock.ts';
import type { Variant } from './options.ts';
import type { Phrase } from './phrases.ts';
import type { MatchDetail, MatchPage, ProfileView } from './records.ts';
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
  | 'is-playing'
  | 'too-many-games'
  | 'not-in-ranked'
  | 'not-in-dark'
  | 'match-not-found'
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
  readonly reason: GameResult['reason'] | DarkResult['reason'] | 'timeout' | 'resign' | 'agreement' | 'abandoned';
}

export interface PlayerView {
  readonly name: string;
  /** Rating before the game; null in private rooms. */
  readonly rating: number | null;
  /** Server time at which an absent player loses; null while connected. */
  readonly absentUntil: number | null;
}

/** What everyone may know about a room, whether playing or watching. */
export interface WatchSnapshot {
  readonly code: string;
  /** Identifies this one game in the players' records. */
  readonly matchId: string;
  readonly variant: Variant;
  readonly ranked: boolean;
  readonly status: 'waiting' | 'playing' | 'finished';
  readonly players: Readonly<Record<Side, PlayerView | null>>;
  readonly control: TimeControl;
  readonly clocks: Readonly<Record<Side, Clock>>;
  readonly turnStartedAt: number;
  readonly serverNow: number;
  /** In dark chess a flip is recorded with the piece it turned up; what is still face down is unknown. */
  readonly moves: readonly string[];
  readonly result: MatchResult | null;
  /** Set once a ranked result has been recorded. */
  readonly ratingChange: Readonly<Record<Side, number>> | null;
  readonly watchers: number;
}

/** The complete state of a room as one player sees it. */
export interface RoomSnapshot extends WatchSnapshot {
  readonly you: Side;
  readonly offer: Offer | null;
  /** What the opponent has just refused this player, if anything. */
  readonly declined: OfferKind | null;
  /** Highest `clientSeq` handled for this player. */
  readonly lastSeq: number;
}

export interface LiveGame {
  readonly code: string;
  readonly red: { readonly name: string; readonly rating: number };
  readonly black: { readonly name: string; readonly rating: number };
  readonly plies: number;
  readonly watchers: number;
}

export interface Said {
  readonly code: string;
  readonly from: Side | 'watcher';
  readonly phrase: Phrase;
}

export type Reply<T = object> = ({ readonly ok: true } & T) | { readonly ok: false; readonly error: ErrorCode };

export interface ReplyData {
  'room:create': { readonly code: string };
  'room:join': { readonly room: RoomSnapshot };
  'room:leave': object;
  /** `code` is set when a ranked game is still going on. */
  'queue:join': { readonly rating: number; readonly code: string | null };
  /** `code` is set when an opponent had been found before the cancellation arrived. */
  'queue:leave': { readonly code: string | null };
  'watch:list': { readonly games: readonly LiveGame[] };
  'watch:join': { readonly room: WatchSnapshot };
  'watch:leave': object;
  'chat:say': object;
  'profile:get': { readonly profile: ProfileView };
  'match:list': { readonly page: MatchPage };
  'match:get': { readonly match: MatchDetail };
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
  'queue:matched': (match: { readonly code: string }) => void;
  'room:state': (room: RoomSnapshot) => void;
  'watch:state': (room: WatchSnapshot) => void;
  'watch:count': (count: { readonly code: string; readonly watchers: number }) => void;
  'chat:said': (said: Said) => void;
  'room:closed': (room: { readonly code: string }) => void;
}
