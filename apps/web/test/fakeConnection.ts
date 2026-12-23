import type { ClientMessageName, RoomSnapshot, Said, WatchSnapshot } from '@xiangqi/protocol';
import type { Connection, ConnectionListener, RequestReply } from '../src/online/connection.ts';

export const NOW = 1_800_000_000_000;

export function snapshot(change: Partial<RoomSnapshot> = {}): RoomSnapshot {
  return {
    code: '884920',
    watchers: 0,
    matchId: '7d4b8c9e-2f8e-4d4e-9c55-0f7a7a3b8f00',
    variant: 'xiangqi',
    ranked: false,
    ratingChange: null,
    status: 'playing',
    you: 'red',
    players: { red: { name: '棋友 1111', rating: null, absentUntil: null }, black: { name: '棋友 2222', rating: null, absentUntil: null } },
    control: { mainMs: 600_000, stepMs: 60_000, byoyomiMs: 30_000, periods: 3 },
    clocks: { red: { mainLeft: 600_000, periodsLeft: 3 }, black: { mainLeft: 600_000, periodsLeft: 3 } },
    turnStartedAt: NOW,
    serverNow: NOW,
    moves: [],
    offer: null,
    result: null,
    declined: null,
    lastSeq: 0,
    ...change,
  };
}

type Answer = RequestReply<ClientMessageName>;

/** Stands in for the network: tests decide what the server answers and announces. */
export function createFakeConnection(answers: Partial<Record<ClientMessageName, () => Answer | Promise<Answer>>> = {}) {
  const listeners = new Set<ConnectionListener>();
  const sent: { name: ClientMessageName; payload: unknown }[] = [];
  let online = true;
  const tell = (event: (listener: ConnectionListener) => void) => listeners.forEach(event);

  const connection: Connection = {
    request: async (name, payload) => {
      sent.push({ name, payload });
      return (await (answers[name]?.() ?? { ok: true })) as never;
    },
    startGoogleLogin: async () => 'https://accounts.example/consent',
    claimLogin: async () => true,
    signOut: () => void sent.push({ name: 'profile:get', payload: 'signed out' }),
    subscribe: (listener) => {
      listeners.add(listener);
      if (online) listener.onConnect?.();
      return () => void listeners.delete(listener);
    },
  };
  return {
    connection,
    sent,
    answers,
    announce: (room: RoomSnapshot) => tell((l) => l.onState?.(room)),
    closeRoom: (code: string) => tell((l) => l.onClosed?.(code)),
    match: (code: string) => tell((l) => l.onMatched?.(code)),
    watch: (room: WatchSnapshot) => tell((l) => l.onWatch?.(room)),
    count: (code: string, watchers: number) => tell((l) => l.onWatchers?.(code, watchers)),
    say: (said: Said) => tell((l) => l.onSaid?.(said)),
    drop: () => {
      online = false;
      tell((l) => l.onDisconnect?.());
    },
    restore: () => {
      online = true;
      tell((l) => l.onConnect?.());
    },
  };
}
