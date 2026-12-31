import type { Level } from '@xiangqi/ai';
import type { DarkDeal, DarkGame, Side } from '@xiangqi/rules';
import { useEffect, useState } from 'react';
import { preloadPieceFonts } from '../board/BoardSurface.tsx';
import { Choice } from '../Choice.tsx';
import { createDarkComputer, type DarkComputer } from '../computer/computer.ts';
import { SEAT_NAMES } from '../labels.ts';
import { loadDarkSession } from '../localSession.ts';
import { readLocalStats, summarizeVariantStats } from '../localStats.ts';
import { LEVELS } from '../pages/ComputerPage.tsx';
import { Link } from '../router.tsx';
import type { Cue } from '../sound/cues.ts';
import { TURN_SECOND_OPTIONS, TURN_SECONDS } from '../turnTimer.ts';
import { DarkLocalGame } from './DarkLocalGame.tsx';

const SEATS: readonly { readonly value: Side; readonly label: string }[] = [
  { value: 'red', label: SEAT_NAMES.red }, { value: 'black', label: SEAT_NAMES.black },
];

interface DarkComputerPageProps {
  readonly createComputer?: () => DarkComputer;
  readonly createDeal?: () => DarkDeal;
  readonly playCue?: ((cue: Cue) => void) | undefined;
}

export function DarkComputerPage({ createComputer = createDarkComputer, createDeal, playCue }: DarkComputerPageProps) {
  const [level, setLevel] = useState<Level>('easy');
  const [seat, setSeat] = useState<Side>('red');
  const [turnSeconds, setTurnSeconds] = useState<number>(TURN_SECONDS);
  const [startedTable, setStartedTable] = useState<{ readonly game: DarkGame; readonly deal: DarkDeal } | undefined>(undefined);
  const [isStarted, setIsStarted] = useState(false);
  const [saved] = useState(() => loadDarkSession('dark-computer'));
  const stats = summarizeVariantStats(readLocalStats(), 'dark');

  useEffect(() => {
    preloadPieceFonts();
  }, []);

  if (isStarted) {
    const levelName = LEVELS.find((option) => option.value === level)!.label;
    return (
      <DarkLocalGame
        initialTable={startedTable}
        initialTurnSeconds={turnSeconds}
        sessionKey="dark-computer"
        playCue={playCue}
        createDeal={createDeal}
        opponent={{ createComputer, level, levelName, human: seat }}
      />
    );
  }
  const resumeSaved = () => {
    if (!saved) return;
    setLevel(saved.level ?? 'easy');
    setSeat(saved.human ?? 'red');
    setTurnSeconds(saved.turnSeconds);
    setStartedTable({ game: saved.game, deal: saved.deal });
    setIsStarted(true);
  };
  return (
    <main className="page page-setup">
      <h1>和電腦玩暗棋</h1>
      <Choice legend="難度" name="level" options={LEVELS} value={level} onChange={setLevel} />
      <Choice legend="順序" name="seat" options={SEATS} value={seat} onChange={setSeat} />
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
      <p className="room-terms">先手翻出的第一枚棋子決定雙方顏色。電腦和你一樣看不到蓋住的棋子。進度會自動暫存在此裝置。</p>
    </main>
  );
}
