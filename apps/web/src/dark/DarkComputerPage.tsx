import type { Level } from '@xiangqi/ai';
import type { DarkDeal, Side } from '@xiangqi/rules';
import { useEffect, useState } from 'react';
import { preloadPieceFonts } from '../board/BoardSurface.tsx';
import { Choice } from '../Choice.tsx';
import { createDarkComputer, type DarkComputer } from '../computer/computer.ts';
import { SEAT_NAMES } from '../labels.ts';
import { LEVELS } from '../pages/ComputerPage.tsx';
import { Link } from '../router.tsx';
import type { Cue } from '../sound/cues.ts';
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
  const [isStarted, setIsStarted] = useState(false);

  useEffect(() => {
    preloadPieceFonts();
  }, []);

  if (isStarted) {
    const levelName = LEVELS.find((option) => option.value === level)!.label;
    return <DarkLocalGame playCue={playCue} createDeal={createDeal} opponent={{ createComputer, level, levelName, human: seat }} />;
  }
  return (
    <main className="page page-setup">
      <h1>和電腦玩暗棋</h1>
      <Choice legend="難度" name="level" options={LEVELS} value={level} onChange={setLevel} />
      <Choice legend="順序" name="seat" options={SEATS} value={seat} onChange={setSeat} />
      <div className="actions">
        <button type="button" className="is-primary" onClick={() => setIsStarted(true)}>開始對弈</button>
        <Link to="/" className="button">回大廳</Link>
      </div>
      <p className="room-terms">先手翻出的第一枚棋子決定雙方顏色。電腦和你一樣看不到蓋住的棋子。離開頁面後棋局不會保留。</p>
    </main>
  );
}
