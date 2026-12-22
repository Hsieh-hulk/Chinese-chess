import type { Level } from '@xiangqi/ai';
import {
  createGame, opponentOf, playMove, undoMoves, type Game, type Move, type Side,
} from '@xiangqi/rules';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Board } from './board/Board.tsx';
import { SettingsButtons, useBoardSettings } from './boardSettings.tsx';
import type { Computer } from './computer/computer.ts';
import { resultHeadline, resultReason, SIDE_NAMES } from './labels.ts';
import { MoveList } from './MoveList.tsx';
import { PlayerBar } from './PlayerBar.tsx';
import { Link } from './router.tsx';
import { cueFor, type Cue } from './sound/cues.ts';

const BOTH_SIDES: readonly Side[] = ['red', 'black'];
/** Even a quick answer waits this long, so that the own move can be taken in first. */
const MIN_THINKING_MS = 600;

export interface ComputerOpponent {
  readonly createComputer: () => Computer;
  readonly level: Level;
  readonly levelName: string;
  /** The side the person plays. */
  readonly human: Side;
}

interface LocalGameProps {
  readonly initialFen?: string;
  readonly playCue?: ((cue: Cue) => void) | undefined;
  /** Without one, two people share the device. */
  readonly opponent?: ComputerOpponent;
}

/** Asks the computer for a move whenever it is its turn. Returns whether it has failed. */
function useComputer(opponent: ComputerOpponent | undefined, game: Game, onMove: (move: Move) => void): boolean {
  const [hasFailed, setHasFailed] = useState(false);
  const computer = useRef<Computer | null>(null);
  const createComputer = opponent?.createComputer;
  const level = opponent?.level;
  const isItsTurn = opponent !== undefined && !game.result && game.position.turn !== opponent.human;
  const answer = useEffectEvent(onMove);

  useEffect(() => {
    if (!createComputer) return;
    const created = createComputer();
    computer.current = created;
    return () => created.close();
  }, [createComputer]);

  useEffect(() => {
    if (!isItsTurn || !level || !computer.current) return;
    let isCurrent = true;
    const pause = new Promise((resolve) => setTimeout(resolve, MIN_THINKING_MS));
    Promise.all([computer.current.choose(game, level), pause]).then(
      ([move]) => {
        if (isCurrent && move) answer(move);
      },
      (error: unknown) => {
        console.error('The computer could not move', error);
        if (isCurrent) setHasFailed(true);
      },
    );
    return () => void (isCurrent = false);
  }, [isItsTurn, level, game]);

  return hasFailed;
}

function statusText(game: Game, inCheck: boolean, human: Side | undefined): string {
  if (game.result) return `${resultHeadline(game.result)}，${resultReason(game.result)}`;
  const { turn } = game.position;
  const next = human === undefined ? `輪到${SIDE_NAMES[turn]}` : turn === human ? '輪到你走棋' : '電腦思考中';
  return (inCheck ? '將軍！' : '') + next;
}

/** A game on this device, between two people or against the computer. */
export function LocalGame({ initialFen, playCue, opponent }: LocalGameProps) {
  const [game, setGame] = useState(() => createGame(initialFen));
  const [confirming, setConfirming] = useState(false);
  const settings = useBoardSettings();
  const human = opponent?.human;
  const { turn } = game.position;

  const latest = game.history.at(-1);
  const inCheck = !game.result && latest?.check === true;
  const bottomSide: Side = (human === 'black') !== settings.turned ? 'black' : 'red';
  const announcement = game.result ? resultHeadline(game.result) : inCheck ? '將軍' : null;
  // Against the computer, its answer goes together with the own move.
  const pliesToUndo = human !== undefined && turn === human ? 2 : 1;

  const handleMove = (move: Move) => {
    const outcome = playMove(game, move);
    if (!outcome.ok) return;
    setGame(outcome.game);
    const cue = cueFor(outcome.game);
    if (cue && !settings.muted) playCue?.(cue);
  };
  const hasFailed = useComputer(opponent, game, handleMove);

  const restart = () => {
    setGame(createGame(initialFen));
    setConfirming(false);
  };
  const requestRestart = () => {
    if (game.result || game.history.length === 0) restart();
    else setConfirming(true);
  };

  const player = (side: Side) => {
    const isActive = !game.result && turn === side;
    const outcome = game.result && (game.result.winner === null ? '和棋' : game.result.winner === side ? '勝' : '負');
    const name = !opponent ? SIDE_NAMES[side] : side === human ? '你' : `電腦（${opponent.levelName}）`;
    return <PlayerBar side={side} name={name} note={outcome ?? (isActive ? '請走棋' : '等待對方')} isActive={isActive} />;
  };

  return (
    <main className="match">
      <h1><Link to="/">象棋</Link></h1>
      {player(opponentOf(bottomSide))}
      <Board
        game={game}
        flipped={bottomSide === 'black'}
        controls={human === undefined ? BOTH_SIDES : [human]}
        announcement={announcement}
        confirmMoves={settings.confirmMoves}
        onMove={(move) => {
          setConfirming(false);
          handleMove(move);
        }}
      />
      {player(bottomSide)}
      <section className="record" aria-label="對局紀錄">
        <p role="status" className={game.result || inCheck ? 'status is-urgent' : 'status'}>
          {latest && <span className="visually-hidden">{`${SIDE_NAMES[latest.side]}${latest.notation}。`}</span>}
          {statusText(game, inCheck, human)}
        </p>
        {hasFailed && <p role="alert" className="notice">電腦無法思考。請檢查網路，再重新整理頁面開始新的一局。</p>}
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
            <button
              type="button"
              disabled={game.history.length < pliesToUndo}
              onClick={() => setGame(undoMoves(game, pliesToUndo))}
            >
              悔棋
            </button>
            <SettingsButtons settings={settings} />
            <button type="button" className={game.result ? 'is-primary' : undefined} onClick={requestRestart}>
              {game.result ? '再來一局' : '新對局'}
            </button>
          </>
        )}
      </div>
    </main>
  );
}
