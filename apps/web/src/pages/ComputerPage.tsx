import type { Level } from '@xiangqi/ai';
import type { Side } from '@xiangqi/rules';
import { useEffect, useState } from 'react';
import { preloadPieceFonts } from '../board/BoardSurface.tsx';
import { Choice } from '../Choice.tsx';
import { createComputer as createWorkerComputer, type Computer } from '../computer/computer.ts';
import { LocalGame } from '../LocalGame.tsx';
import { Link } from '../router.tsx';
import type { Cue } from '../sound/cues.ts';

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
  const [isStarted, setIsStarted] = useState(false);

  useEffect(() => {
    preloadPieceFonts();
  }, []);

  if (isStarted) {
    const levelName = LEVELS.find((option) => option.value === level)!.label;
    return <LocalGame playCue={playCue} opponent={{ createComputer, level, levelName, human: side }} />;
  }
  return (
    <main className="page page-setup">
      <h1>和電腦下棋</h1>
      <Choice legend="難度" name="level" options={LEVELS} value={level} onChange={setLevel} />
      <Choice legend="我執" name="side" options={SIDES} value={side} onChange={setSide} />
      <div className="actions">
        <button type="button" className="is-primary" onClick={() => setIsStarted(true)}>開始對弈</button>
        <Link to="/" className="button">回大廳</Link>
      </div>
      <p className="room-terms">電腦在你的裝置上思考。不計積分，可以悔棋。離開頁面後棋局不會保留。</p>
    </main>
  );
}
