import { MAX_RATED_GAMES_PER_PAIR, MIN_RATED_PLIES } from '@xiangqi/protocol';
import { useEffect, useState } from 'react';
import type { Connection, RequestError } from '../online/connection.ts';
import { errorMessage } from '../online/errors.ts';
import { formatClock } from '../online/formatClock.ts';
import { useNow } from '../online/useNow.ts';
import { Link, navigate } from '../router.tsx';

/** Waits in the queue for as long as the page is open. */
export function Ranked({ connection }: { connection: Connection }) {
  const [startedAt] = useState(() => Date.now());
  const [online, setOnline] = useState(false);
  const [rating, setRating] = useState<number | null>(null);
  const [error, setError] = useState<RequestError | null>(null);
  const now = useNow(error === null);

  useEffect(() => {
    let isOpen = true;
    const enter = async () => {
      const reply = await connection.request('queue:join', {});
      if (!isOpen) return;
      if (!reply.ok) setError(reply.error);
      else if (reply.code) navigate(`/room/${reply.code}`, { replace: true });
      else setRating(reply.rating);
    };
    const unsubscribe = connection.subscribe({
      onConnect: () => {
        setOnline(true);
        void enter();
      },
      onDisconnect: () => setOnline(false),
      // Going back from the game must not start another search.
      onMatched: (code) => navigate(`/room/${code}`, { replace: true }),
    });
    return () => {
      isOpen = false;
      unsubscribe();
      void connection.request('queue:leave', {}).then((reply) => {
        // An opponent was found first; not turning up would lose the game.
        const path = reply.ok && reply.code ? `/room/${reply.code}` : null;
        if (path && window.location.pathname !== path) navigate(path);
      });
    };
  }, [connection]);

  if (error) {
    return (
      <main className="page">
        <h1>無法開始配對</h1>
        <p role="alert">{errorMessage(error)}</p>
        <div className="actions"><Link to="/" className="button is-primary">回大廳</Link></div>
      </main>
    );
  }
  return (
    <main className="page">
      <h1>尋找對手中</h1>
      <p className="room-code" role="timer">{formatClock(Math.floor((now - startedAt) / 1000) * 1000)}</p>
      <p>
        {!online && '連線中斷，正在重新連線…'}
        {online && rating !== null && `你的積分 ${rating}。等得越久，可接受的積分差距越大。`}
      </p>
      <div className="actions"><Link to="/" className="button">取消配對</Link></div>
      <p className="room-terms">局時 10 分，步時 60 秒，讀秒 30 秒 3 次。排位賽不能悔棋。{MIN_RATED_PLIES} 步內結束的對局不計分，同兩位玩家一天最多計分 {MAX_RATED_GAMES_PER_PAIR} 局。</p>
    </main>
  );
}
