import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { Link } from '../router.tsx';
import type { Cue } from '../sound/cues.ts';
import { rememberRoom } from './activeRoom.ts';
import type { Connection } from './connection.ts';
import { errorMessage } from './errors.ts';
import { OnlineMatch } from './OnlineMatch.tsx';
import { RoomClient } from './roomClient.ts';
import { WaitingRoom } from './WaitingRoom.tsx';

interface OnlineRoomProps {
  readonly connection: Connection;
  readonly code: string;
  readonly playCue: ((cue: Cue) => void) | undefined;
}

function Message({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <main className="page">
      <h1>{title}</h1>
      <p>{text}</p>
      <div className="actions">
        {children}
        <Link to="/" className={children ? 'button' : 'button is-primary'}>回大廳</Link>
      </div>
    </main>
  );
}

export function OnlineRoom({ connection, code, playCue }: OnlineRoomProps) {
  const client = useMemo(() => new RoomClient(connection, code), [connection, code]);
  const state = useSyncExternalStore(client.subscribe, client.getState);

  useEffect(() => {
    client.start();
    return () => client.stop();
  }, [client]);

  const { phase, room, error } = state;
  const status = phase === 'open' ? room?.status : phase === 'joining' ? undefined : 'gone';
  useEffect(() => {
    if (status) rememberRoom(code, status);
  }, [code, status]);

  if (phase === 'closed') return <Message title="房間已關閉" text="這個房間已經結束，可以回大廳建立新的房間。" />;
  if (phase === 'failed' && error) {
    return (
      <Message title="無法加入房間" text={errorMessage(error)}>
        {error === 'room-full' && <Link to={`/watch/${code}`} className="button is-primary">觀戰</Link>}
      </Message>
    );
  }
  if (!room) return <Message title="正在加入房間" text="連線中，通常只需要幾秒。" />;
  if (room.status === 'waiting') return <WaitingRoom room={room} />;
  return <OnlineMatch connection={connection} client={client} state={state} room={room} playCue={playCue} />;
}
