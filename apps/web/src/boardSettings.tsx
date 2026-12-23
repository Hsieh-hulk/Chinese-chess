import { useState } from 'react';
import { storage } from './storage.ts';

const MUTED_KEY = 'xiangqi-muted';
const CONFIRM_KEY = 'xiangqi-confirm-moves';

/** An on/off choice remembered on this device. */
export function useStoredFlag(key: string): [boolean, () => void] {
  const [isOn, setIsOn] = useState(() => storage.read(key) === '1');
  const toggle = () => {
    storage.write(key, isOn ? null : '1');
    setIsOn(!isOn);
  };
  return [isOn, toggle];
}

export interface BoardSettings {
  /** Whether the player has turned the board around from its usual orientation. */
  readonly turned: boolean;
  readonly muted: boolean;
  readonly confirmMoves: boolean;
  readonly toggleTurned: () => void;
  readonly toggleMuted: () => void;
  readonly toggleConfirm: () => void;
}

/** Sound and confirmation are remembered on this device; the orientation is per game. */
export function useBoardSettings(): BoardSettings {
  const [turned, setTurned] = useState(false);
  const [muted, toggleMuted] = useStoredFlag(MUTED_KEY);
  const [confirmMoves, toggleConfirm] = useStoredFlag(CONFIRM_KEY);
  return { turned, muted, confirmMoves, toggleTurned: () => setTurned(!turned), toggleMuted, toggleConfirm };
}

interface SettingsButtonsProps {
  readonly settings: BoardSettings;
  readonly canMove?: boolean;
  /** Off for dark chess, where neither player has an end of the board. */
  readonly canTurn?: boolean;
}

export function SettingsButtons({ settings, canMove = true, canTurn = true }: SettingsButtonsProps) {
  return (
    <>
      {canTurn && <button type="button" onClick={settings.toggleTurned}>翻轉棋盤</button>}
      <button type="button" onClick={settings.toggleMuted}>{settings.muted ? '開啟音效' : '關閉音效'}</button>
      {canMove && (
        <button type="button" onClick={settings.toggleConfirm}>
          {settings.confirmMoves ? '關閉落子確認' : '開啟落子確認'}
        </button>
      )}
    </>
  );
}
