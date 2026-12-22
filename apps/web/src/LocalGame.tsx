import {
  createGame, opponentOf, playMove, undoMoves, type Game, type Move, type Side,
} from '@xiangqi/rules';
import { useState } from 'react';
import { Board } from './board/Board.tsx';
import { resultHeadline, resultReason, SIDE_NAMES } from './labels.ts';
import { MoveList } from './MoveList.tsx';
import { cueFor, type Cue } from './sound/cues.ts';

const BOTH_SIDES: readonly Side[] = ['red', 'black'];

interface LocalGameProps {
  readonly initialFen?: string;
  readonly playCue?: (cue: Cue) => void;
}

function Player({ side, game }: { side: Side; game: Game }) {
  const isActive = !game.result && game.position.turn === side;
  const outcome = game.result && (game.result.winner === null ? '和棋' : game.result.winner === side ? '勝' : '負');
  return (
    <div className={`player player-${side}${isActive ? ' is-active' : ''}`} data-player={side}>
      <span className="player-seal" aria-hidden="true">{side === 'red' ? '帥' : '將'}</span>
      <span className="player-name">{SIDE_NAMES[side]}</span>
      <span className="player-note">{outcome ?? (isActive ? '請走棋' : '等待對方')}</span>
    </div>
  );
}

function statusText(game: Game, inCheck: boolean): string {
  if (game.result) return `${resultHeadline(game.result)}，${resultReason(game.result)}`;
  return `${inCheck ? '將軍！' : ''}輪到${SIDE_NAMES[game.position.turn]}`;
}

/** Two players sharing one device. */
export function LocalGame({ initialFen, playCue }: LocalGameProps) {
  const [game, setGame] = useState(() => createGame(initialFen));
  const [flipped, setFlipped] = useState(false);
  const [muted, setMuted] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const latest = game.history.at(-1);
  const inCheck = !game.result && latest?.check === true;
  const bottomSide: Side = flipped ? 'black' : 'red';
  const announcement = game.result ? resultHeadline(game.result) : inCheck ? '將軍' : null;

  const handleMove = (move: Move) => {
    const outcome = playMove(game, move);
    if (!outcome.ok) return;
    setGame(outcome.game);
    setConfirming(false);
    const cue = cueFor(outcome.game);
    if (cue && !muted) playCue?.(cue);
  };

  const restart = () => {
    setGame(createGame(initialFen));
    setConfirming(false);
  };

  const requestRestart = () => {
    if (game.result || game.history.length === 0) restart();
    else setConfirming(true);
  };

  return (
    <main className="match">
      <h1>象棋</h1>
      <Player side={opponentOf(bottomSide)} game={game} />
      <Board game={game} flipped={flipped} controls={BOTH_SIDES} announcement={announcement} onMove={handleMove} />
      <Player side={bottomSide} game={game} />
      <section className="record" aria-label="對局紀錄">
        <p role="status" className={game.result || inCheck ? 'status is-urgent' : 'status'}>
          {latest && <span className="visually-hidden">{`${SIDE_NAMES[latest.side]}${latest.notation}。`}</span>}
          {statusText(game, inCheck)}
        </p>
        <MoveList history={game.history} />
      </section>
      <div className="actions">
        {confirming ? (
          <>
            <button type="button" className="is-primary" onClick={restart}>放棄並重新開始</button>
            <button type="button" onClick={() => setConfirming(false)}>繼續這局</button>
          </>
        ) : (
          <>
            <button type="button" disabled={game.history.length === 0} onClick={() => setGame(undoMoves(game, 1))}>
              悔棋
            </button>
            <button type="button" onClick={() => setFlipped(!flipped)}>翻轉棋盤</button>
            <button type="button" onClick={() => setMuted(!muted)}>{muted ? '開啟音效' : '關閉音效'}</button>
            <button type="button" className={game.result ? 'is-primary' : undefined} onClick={requestRestart}>
              {game.result ? '再來一局' : '新對局'}
            </button>
          </>
        )}
      </div>
    </main>
  );
}
