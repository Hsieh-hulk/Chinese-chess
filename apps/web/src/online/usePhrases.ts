import type { Phrase, Said } from '@xiangqi/protocol';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Connection, RequestError } from './connection.ts';

export interface Heard extends Said {
  readonly id: number;
}

/** What has just been said in a room, each phrase for a few seconds, and a way to answer. */
export function usePhrases(connection: Connection, code: string, visibleMs: number) {
  const [heard, setHeard] = useState<readonly Heard[]>([]);
  const [error, setError] = useState<RequestError | null>(null);
  const lastId = useRef(0);

  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const unsubscribe = connection.subscribe({
      onSaid: (said) => {
        if (said.code !== code) return;
        lastId.current += 1;
        const id = lastId.current;
        setHeard((current) => [...current, { ...said, id }]);
        const timer = setTimeout(() => {
          timers.delete(timer);
          setHeard((current) => current.filter((item) => item.id !== id));
        }, visibleMs);
        timers.add(timer);
      },
    });
    return () => {
      unsubscribe();
      timers.forEach((timer) => clearTimeout(timer));
    };
  }, [connection, code, visibleMs]);

  const say = useCallback(
    async (phrase: Phrase) => {
      const reply = await connection.request('chat:say', { code, phrase });
      setError(reply.ok ? null : reply.error);
    },
    [connection, code],
  );
  return { heard, say, error };
}
