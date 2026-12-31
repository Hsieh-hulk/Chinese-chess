import type { Level } from '@xiangqi/ai';
import type { Game, Side } from '@xiangqi/rules';
import { useEffect, useState } from 'react';
import { preloadPieceFonts } from '../board/BoardSurface.tsx';
import { Choice } from '../Choice.tsx';
import { createComputer as createWorkerComputer, type Computer } from '../computer/computer.ts';
import { LocalGame } from '../LocalGame.tsx';
import { loadXiangqiSession } from '../localSession.ts';
import { readLocalStats, summarizeVariantStats } from '../localStats.ts';
import { Link } from '../router.tsx';
import type { Cue } from '../sound/cues.ts';
import { TURN_SECOND_OPTIONS, TURN_SECONDS } from '../turnTimer.ts';

export const LEVELS: readonly { readonly value: Level; readonly label: string }[] = [
  { value: 'easy', label: '簡單' }, { value: 'medium', label: '中等' }, { value: 'hard', label: '困難' },
];
const SIDES: readonly { readonly value: Side; readonly label: string }[] = [
  { value: 'red', label: '紅方' }, { value: 'black', label: '黑方' },
];

interface ComputerPageProps {
  readonly createComputer?: () => Computer;
  readonly playCue?: ((cue: Cue) => void) | undefined;
}

export function ComputerPage({ createComputer = createWorkerComputer, playCue }: ComputerPageProps) {
  const [level, setLevel] = useState<Level>('easy');
  const [side, setSide] = useState<Side>('red');
  const [turnSeconds, setTurnSeconds] = useState<number>(TURN_SECONDS);
  const [startedGame, setStartedGame] = useState<Game | undefined>(undefined);
  const [isStarted, setIsStarted] = useState(false);
  const [saved] = useState(() => loadXiangqiSession('xiangqi-computer'));
  const stats = summarizeVariantStats(readLocalStats(), 'xiangqi');

  useEffect(() => {
    preloadPieceFonts();
  }, []);

  if (isStarted) {
    const levelName = LEVELS.find((option) => option.value === level)!.label;
    return (
      <LocalGame
        initialGame={startedGame}
        initialTurnSeconds={turnSeconds}
        sessionKey="xiangqi-computer"
        playCue={playCue}
        opponent={{ createComputer, level, levelName, human: side }}
      />
    );
  }
  const resumeSaved = () => {
    if (!saved) return;
    setLevel(saved.level ?? 'easy');
    setSide(saved.human ?? 'red');
    setTurnSeconds(saved.turnSeconds);
    setStartedGame(saved.game);
    setIsStarted(true);
  };
  return (
    <main className="page page-setup">
      <h1>和電腦下棋</h1>
      <Choice legend="難度" name="level" options={LEVELS} value={level} onChange={setLevel} />
      <Choice legend="我執" name="side" options={SIDES} value={side} onChange={setSide} />
      <Choice legend="步時" name="turnSeconds" options={TURN_SECOND_OPTIONS} value={turnSeconds} onChange={setTurnSeconds} />
      {stats.total > 0 && (
        <p className="local-stats">
          本機人機戰績：{stats.wins} 勝 {stats.losses} 負 {stats.draws} 和（勝率 {stats.winRate}%）
        </p>
      )}
      <div className="actions">
        <button type="button" className="is-primary" onClick={() => setIsStarted(true)}>開始對弈</button>
        {saved && <button type="button" onClick={resumeSaved}>繼續上次對局</button>}
        <Link to="/" className="button">回大廳</Link>
      </div>
      <p className="room-terms">電腦在你的裝置上思考。不計積分，可以悔棋。進度會自動暫存在此裝置。</p>
    </main>
  );
}
