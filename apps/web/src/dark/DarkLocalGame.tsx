import {
  createDarkGame, createDeal, opponentOf, playDark, resolveDark, type DarkDeal, type DarkGame, type DarkRequest, type Side,
} from '@xiangqi/rules';
import { useState } from 'react';
import { SettingsButtons, useBoardSettings } from '../boardSettings.tsx';
import { useComputer, type Opponent } from '../computer/useComputer.ts';
import { resultReason, SEAT_NAMES, SIDE_NAMES } from '../labels.ts';
import { DARK_HINT, MoveList } from '../MoveList.tsx';
import { colorIn, darkNote, headlineOf, latestMove, seatName, type Played } from '../played.ts';
import { PlayerBar } from '../PlayerBar.tsx';
import { Link } from '../router.tsx';
import { cueFor, type Cue } from '../sound/cues.ts';
import { triggerHaptic } from '../sound/haptics.ts';
import { DarkBoard } from './DarkBoard.tsx';

const BOTH_SEATS: readonly Side[] = ['red', 'black'];

const shuffledDeal = (): DarkDeal => createDeal((limit) => Math.floor(Math.random() * limit));

interface DarkLocalGameProps {
  readonly playCue?: ((cue: Cue) => void) | undefined;
  /** Without one, two people share the device. */
  readonly opponent?: Opponent<DarkGame, DarkRequest>;
  readonly createDeal?: (() => DarkDeal) | undefined;
}

function statusText(played: Played & { variant: 'dark' }, human: Side | undefined): string {
  const { result, position: { turn } } = played.game;
  if (result) return `${headlineOf(played, result)}，${resultReason(result)}`;
  if (human === undefined) return `輪到${seatName(played, turn)}`;
  return turn === human ? '輪到你走棋' : '電腦思考中';
}

/** Dark chess on this device, between two people or against the computer. */
export function DarkLocalGame({ playCue, opponent, createDeal: deal = shuffledDeal }: DarkLocalGameProps) {
  const [table, setTable] = useState(() => ({ game: createDarkGame(), deal: deal() }));
  const [confirming, setConfirming] = useState(false);
  const settings = useBoardSettings();
  const { game } = table;
  const played = { variant: 'dark', game } as const;
  const human = opponent?.human;
  const bottomSeat = human ?? 'red';

  const handleRequest = (request: DarkRequest) => {
    const outcome = playDark(game, resolveDark(request, table.deal));
    if (!outcome.ok) return;
    setTable({ ...table, game: outcome.game });
    const cue = cueFor(outcome.game);
    if (cue) {
      if (cue !== 'check') triggerHaptic(cue);
      if (!settings.muted) playCue?.(cue);
    }
  };
  const handleSelect = () => {
    triggerHaptic('select');
    if (!settings.muted) playCue?.('select');
  };
  const hasFailed = useComputer(opponent, game, handleRequest);

  const restart = () => {
    setTable({ game: createDarkGame(), deal: deal() });
    setConfirming(false);
  };
  const requestRestart = () => {
    if (game.result || game.history.length === 0) restart();
    else setConfirming(true);
  };

  const player = (seat: Side) => {
    const isActive = !game.result && game.position.turn === seat;
    const outcome = game.result && (game.result.winner === null ? '和棋' : game.result.winner === seat ? '勝' : '負');
    const color = colorIn(played, seat);
    const who = !opponent ? SEAT_NAMES[seat] : seat === human ? '你' : `電腦（${opponent.levelName}）`;
    return (
      <PlayerBar
        side={seat}
        color={color}
        name={color ? `${who}，${SIDE_NAMES[color]}` : who}
        note={outcome ?? (isActive ? '請走棋' : '等待對方')}
        isActive={isActive}
      />
    );
  };

  const note = darkNote(played);
  return (
    <main className="match match-dark">
      <h1><Link to="/">暗棋</Link></h1>
      {player(opponentOf(bottomSeat))}
      <DarkBoard
        game={game}
        controls={human === undefined ? BOTH_SEATS : [human]}
        bottomColor={colorIn(played, bottomSeat)}
        announcement={game.result && headlineOf(played, game.result)}
        confirmMoves={settings.confirmMoves}
        onRequest={(request) => {
          setConfirming(false);
          handleRequest(request);
        }}
        onSelect={handleSelect}
      />
      {player(bottomSeat)}
      <section className="record" aria-label="對局紀錄">
        <p role="status" className={game.result ? 'status is-urgent' : 'status'}>
          <span className="visually-hidden">{latestMove(played)}</span>
          {statusText(played, human)}
          {note && <span className="status-note">{note}</span>}
        </p>
        {hasFailed && <p role="alert" className="notice">電腦無法思考。請檢查網路，再重新整理頁面開始新的一局。</p>}
        <MoveList history={game.history} hint={DARK_HINT} />
      </section>
      <div className="actions">
        {confirming ? (
          <>
            <button type="button" className="is-primary" onClick={restart}>放棄並重新開始</button>
            <button type="button" onClick={() => setConfirming(false)}>繼續這局</button>
          </>
        ) : (
          <>
            <button type="button" className={game.result ? 'is-primary' : undefined} onClick={requestRestart}>
              {game.result ? '再來一局' : '新對局'}
            </button>
            <SettingsButtons settings={settings} canTurn={false} />
          </>
        )}
      </div>
    </main>
  );
}
