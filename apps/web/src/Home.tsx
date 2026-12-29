import { MAIN_MINUTES, VARIANTS, type ClientPayload } from '@xiangqi/protocol';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Choice } from './Choice.tsx';
import { readActiveRoom } from './online/activeRoom.ts';
import type { Connection, RequestError } from './online/connection.ts';
import { errorMessage } from './online/errors.ts';
import { GAME_NAMES } from './played.ts';
import { Link, navigate } from './router.tsx';
import { STATIC_ONLY } from './site.ts';

type RoomOptions = ClientPayload<'room:create'>;

const SIDES: readonly { readonly value: RoomOptions['side']; readonly label: string }[] = [
  { value: 'red', label: '紅方' },
  { value: 'black', label: '黑方' },
  { value: 'random', label: '隨機' },
];
/** Colours in dark chess come from the first flip, so there one chooses who begins. */
const SEATS: typeof SIDES = [
  { value: 'red', label: '先手' },
  { value: 'black', label: '後手' },
  { value: 'random', label: '隨機' },
];

function CreateRoom({ connection }: { connection: Connection }) {
  const [options, setOptions] = useState<RoomOptions>({ mainMinutes: 10, side: 'random' });
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<RequestError | null>(null);

  const isShown = useRef(false);
  useEffect(() => {
    isShown.current = true;
    return () => void (isShown.current = false);
  }, []);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setIsBusy(true);
    setError(null);
    const reply = await connection.request('room:create', options);
    if (!isShown.current) {
      // The host has moved on meanwhile, so nobody will wait in this room.
      if (reply.ok) void connection.request('room:leave', { code: reply.code });
      return;
    }
    setIsBusy(false);
    if (reply.ok) navigate(`/room/${reply.code}`);
    else setError(reply.error);
  };

  return (
    <form onSubmit={(event) => void create(event)}>
      <h2>和朋友下棋</h2>
      <Choice
        legend="玩法"
        name="variant"
        options={VARIANTS.map((variant) => ({ value: variant, label: GAME_NAMES[variant] }))}
        value={options.variant ?? 'xiangqi'}
        onChange={(variant) => setOptions({ ...options, variant })}
      />
      <Choice
        legend="每方局時"
        name="mainMinutes"
        options={MAIN_MINUTES.map((minutes) => ({ value: minutes, label: `${minutes} 分` }))}
        value={options.mainMinutes}
        onChange={(mainMinutes) => setOptions({ ...options, mainMinutes })}
      />
      <Choice
        legend={options.variant === 'dark' ? '順序' : '我執'}
        name="side"
        options={options.variant === 'dark' ? SEATS : SIDES}
        value={options.side}
        onChange={(side) => setOptions({ ...options, side })}
      />
      <button type="submit" className="is-primary" disabled={isBusy}>建立房間</button>
      {error && <p role="alert" className="notice">{errorMessage(error)}</p>}
    </form>
  );
}

function JoinRoom() {
  const [text, setText] = useState('');
  const [isInvalid, setIsInvalid] = useState(false);

  const join = (event: FormEvent) => {
    event.preventDefault();
    const code = text.replace(/\D/g, '');
    if (code.length === 6) navigate(`/room/${code}`);
    else setIsInvalid(true);
  };

  const edit = (value: string) => {
    setText(value);
    setIsInvalid(false);
  };

  return (
    <form onSubmit={join}>
      <div className="join-row">
        <input
          type="text"
          inputMode="numeric"
          autoComplete="off"
          aria-label="房號"
          aria-invalid={isInvalid}
          placeholder="6 位數房號"
          maxLength={9}
          value={text}
          onChange={(event) => edit(event.target.value)}
        />
        <button type="submit">加入房間</button>
      </div>
      {isInvalid && <p role="alert" className="notice">房號是 6 位數字，請再確認一次。</p>}
    </form>
  );
}

export function Home({ connection, staticOnly = STATIC_ONLY }: { connection: Connection; staticOnly?: boolean }) {
  const activeRoom = staticOnly ? null : readActiveRoom();
  return (
    <main className={staticOnly ? 'home home-static' : 'home'}>
      <h1>象棋<span className="title-stamp" aria-hidden="true">弈</span></h1>
      <span className="home-seal" aria-hidden="true">帥</span>
      {activeRoom && <Link to={`/room/${activeRoom}`} className="button is-primary">回到進行中的對局</Link>}
      {!staticOnly && (
        <section>
          <h2>排位賽</h2>
          <p>依實力自動配對，勝負會改變積分。</p>
          <Link to="/ranked" className="button is-primary">開始配對</Link>
        </section>
      )}
      <section>
        <h2>象棋</h2>
        <p>和電腦對戰，或兩人輪流使用同一台裝置。不計積分。</p>
        <div className="join-row">
          <Link to="/computer" className="button is-primary">和電腦下棋</Link>
          <Link to="/local" className="button">同一台裝置雙人對弈</Link>
        </div>
      </section>
      <section>
        <h2>暗棋</h2>
        <p>半張棋盤，32 枚棋子全部蓋住。第一次翻子決定雙方顏色。</p>
        <div className="join-row">
          <Link to="/dark/computer" className="button is-primary">和電腦玩暗棋</Link>
          <Link to="/dark" className="button">同一台裝置玩暗棋</Link>
        </div>
      </section>
      {staticOnly ? (
        <p className="room-terms">目前為靜態試玩版，開放電腦對戰與同機雙人對弈。</p>
      ) : (
        <>
          <CreateRoom connection={connection} />
          <JoinRoom />
          <div className="actions">
            <Link to="/watch" className="button">觀戰</Link>
            <Link to="/me" className="button">我的戰績</Link>
            <Link to="/privacy" className="button">隱私說明</Link>
          </div>
        </>
      )}
    </main>
  );
}
