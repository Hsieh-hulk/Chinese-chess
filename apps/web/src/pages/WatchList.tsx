import type { Connection } from '../online/connection.ts';
import { errorMessage } from '../online/errors.ts';
import { useRequest } from '../online/useRequest.ts';
import { Link } from '../router.tsx';

export function WatchList({ connection }: { connection: Connection }) {
  const { reply, reload } = useRequest(connection, 'watch:list', {});
  return (
    <main className="page">
      <h1>觀戰</h1>
      {!reply && <p>正在尋找進行中的排位賽…</p>}
      {reply && !reply.ok && <p role="alert" className="notice">{errorMessage(reply.error)}</p>}
      {reply?.ok && reply.games.length === 0 && (
        <p>現在沒有進行中的排位賽。想看朋友的對局，請開啟朋友傳來的房間連結。</p>
      )}
      {reply?.ok && reply.games.length > 0 && (
        <ul className="match-list" aria-label="進行中的排位賽">
          {reply.games.map(({ code, red, black, plies, watchers }) => (
            <li key={code}>
              <Link to={`/watch/${code}`} className="match-item">
                <span className="match-outcome" aria-hidden="true">觀</span>
                <span>{`${red.name}（${red.rating}）對 ${black.name}（${black.rating}）`}</span>
                <span className="match-details">{`第 ${plies} 步，${watchers} 人觀戰`}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className="actions">
        <button type="button" onClick={reload}>重新整理</button>
        <Link to="/" className="button">回大廳</Link>
      </div>
    </main>
  );
}
