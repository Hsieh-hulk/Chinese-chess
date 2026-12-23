import type { MatchPage, MatchSummary, ProfileView } from '@xiangqi/protocol';
import { opponentOf } from '@xiangqi/rules';
import { useEffect, useRef, useState } from 'react';
import { resultReason, SEAT_NAMES, SIDE_NAMES, signed } from '../labels.ts';
import { readActiveRoom } from '../online/activeRoom.ts';
import type { Connection, RequestError } from '../online/connection.ts';
import { errorMessage } from '../online/errors.ts';
import { useRequest } from '../online/useRequest.ts';
import { Link } from '../router.tsx';

function MatchItem({ match }: { match: MatchSummary }) {
  const side = match.you ?? 'red';
  const { winner } = match.result;
  const outcome = winner === null ? '和' : winner === side ? '勝' : '負';
  const { change } = match[side];
  const details = [
    resultReason(match.result),
    `${Math.ceil(match.plies / 2)} 回合`,
    match.ranked ? `積分 ${change === null ? '不計' : signed(change)}` : '私人房間',
  ];
  return (
    <li>
      <Link to={`/match/${match.id}`} className="match-item">
        <span className={outcome === '勝' ? 'match-outcome is-urgent' : 'match-outcome'}>{outcome}</span>
        <span>
          {`${match.variant === 'dark' ? `暗棋${SEAT_NAMES[side]}` : `執${SIDE_NAMES[side]}`}，對 ${match[opponentOf(side)].name}`}
        </span>
        <span className="match-details">
          {details.join('，')}，{new Date(match.endedAt).toLocaleDateString('zh-TW')}
        </span>
      </Link>
    </li>
  );
}

function MatchHistory({ connection }: { connection: Connection }) {
  const { reply } = useRequest(connection, 'match:list', { before: null });
  const [older, setOlder] = useState<readonly MatchPage[]>([]);
  const [error, setError] = useState<RequestError | null>(null);
  if (!reply) return <p>正在載入對局紀錄…</p>;
  if (!reply.ok) return <p role="alert" className="notice">{errorMessage(reply.error)}</p>;

  const pages = [reply.page, ...older];
  const matches = pages.flatMap((page) => page.matches);
  const next = pages.at(-1)?.next ?? null;
  const loadMore = async () => {
    setError(null);
    const more = await connection.request('match:list', { before: next });
    if (more.ok) setOlder([...older, more.page]);
    else setError(more.error);
  };

  if (matches.length === 0) return <p>還沒有對局。下完一局後，棋譜會自動存在這裡。</p>;
  return (
    <>
      <ul className="match-list" aria-label="對局紀錄">
        {matches.map((match) => <MatchItem key={match.id} match={match} />)}
      </ul>
      {error && <p role="alert" className="notice">{errorMessage(error)}</p>}
      {next !== null && <button type="button" onClick={() => void loadMore()}>顯示更早的對局</button>}
    </>
  );
}

function Account({ connection, profile, onChange }: {
  connection: Connection; profile: ProfileView; onChange: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  /** Changing the player would forfeit a game that is still going on. */
  const isFree = () => {
    const isBusy = readActiveRoom() !== null;
    setIsPlaying(isBusy);
    return !isBusy;
  };
  const link = async () => {
    if (!isFree()) return;
    const url = await connection.startGoogleLogin();
    if (url) window.location.assign(url);
    else setFailed(true);
  };
  const signOut = () => {
    if (!isFree()) return;
    connection.signOut();
    onChange();
  };

  const warning = isPlaying && (
    <p role="alert" className="notice">你還有一局沒下完，請先完成那一局，否則會因離線判負。</p>
  );

  if (profile.google === 'unavailable') return <p>戰績存在這個瀏覽器。清除瀏覽器資料後就找不回來。</p>;
  if (profile.google === 'linked') {
    return (
      <div className="account">
        <p>已綁定 Google，換裝置登入同一個帳號就能找回戰績。</p>
        <button type="button" onClick={signOut}>在這個裝置登出</button>
        {warning}
      </div>
    );
  }
  return (
    <div className="account">
      <p>綁定 Google 後，換裝置也能找回戰績。如果這個 Google 帳號已有戰績，會改用那份戰績。</p>
      <button type="button" className="is-primary" onClick={() => void link()}>使用 Google 帳號</button>
      {warning}
      {failed && <p role="alert" className="notice">目前連不上 Google 登入，請稍後再試。</p>}
    </div>
  );
}

/** Finishes a sign-in when the browser has just come back from Google. */
function useReturnFromGoogle(connection: Connection) {
  const [outcome] = useState(() => new URLSearchParams(window.location.search).get('login'));
  const [state, setState] = useState<'pending' | 'failed' | 'settled'>(
    outcome === 'done' ? 'pending' : outcome === 'failed' ? 'failed' : 'settled',
  );
  const hasStarted = useRef(false);
  useEffect(() => {
    if (!outcome || hasStarted.current) return;
    hasStarted.current = true;
    window.history.replaceState(null, '', '/me');
    if (outcome === 'done') void connection.claimLogin().then((ok) => setState(ok ? 'settled' : 'failed'));
  }, [connection, outcome]);
  return state;
}

function Profile({ connection, onChange }: { connection: Connection; onChange: () => void }) {
  const { reply, reload } = useRequest(connection, 'profile:get', {});
  if (!reply) return <h1>我的戰績</h1>;
  if (!reply.ok) {
    return (
      <>
        <h1>我的戰績</h1>
        <p role="alert" className="notice">{errorMessage(reply.error)}</p>
        <button type="button" onClick={reload}>重試</button>
      </>
    );
  }
  const { profile } = reply;
  const stats = [['積分', profile.rating], ['勝', profile.wins], ['負', profile.losses], ['和', profile.draws]] as const;
  return (
    <>
      <h1>{profile.name}</h1>
      <dl className="stats">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p>勝負和只計算排位賽。</p>
      <Account connection={connection} profile={profile} onChange={onChange} />
    </>
  );
}

export function Me({ connection }: { connection: Connection }) {
  const login = useReturnFromGoogle(connection);
  // A new player means everything on the page has to be asked for again.
  const [identity, setIdentity] = useState(0);
  if (login === 'pending') return <main className="page"><h1>正在登入</h1></main>;
  return (
    <main className="page" key={identity}>
      {login === 'failed' && <p role="alert" className="notice">Google 登入沒有完成，請再試一次。</p>}
      <Profile connection={connection} onChange={() => setIdentity(identity + 1)} />
      <h2>對局紀錄</h2>
      <MatchHistory connection={connection} />
      <div className="actions"><Link to="/" className="button">回大廳</Link></div>
    </main>
  );
}
