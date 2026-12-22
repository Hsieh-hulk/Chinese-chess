import type { ClientMessageName, ClientPayload } from '@xiangqi/protocol';
import { useCallback, useEffect, useState } from 'react';
import type { Connection, RequestReply } from './connection.ts';

/** Asks the server once when the page opens; `reload` asks again. Null means still waiting. */
export function useRequest<Name extends ClientMessageName>(
  connection: Connection, name: Name, payload: ClientPayload<Name>,
): { reply: RequestReply<Name> | null; reload: () => void } {
  const [reply, setReply] = useState<RequestReply<Name> | null>(null);
  const [attempt, setAttempt] = useState(0);
  const body = JSON.stringify(payload);

  useEffect(() => {
    let isCurrent = true;
    void connection.request(name, JSON.parse(body) as ClientPayload<Name>).then((answer) => {
      if (isCurrent) setReply(answer);
    });
    return () => void (isCurrent = false);
  }, [connection, name, body, attempt]);

  const reload = useCallback(() => {
    setReply(null);
    setAttempt((count) => count + 1);
  }, []);
  return { reply, reload };
}
