import { useEffect, useState } from 'react';
import { storage } from './storage.ts';

const MUTED_KEY = 'xiangqi-muted';
const CONFIRM_KEY = 'xiangqi-confirm-moves';
const THEME_KEY = 'xiangqi-board-theme';

export type BoardTheme = 'wood' | 'terrazzo' | 'slate';

export const BOARD_THEMES: readonly { readonly value: BoardTheme; readonly label: string }[] = [
  { value: 'wood', label: '黃楊木' },
  { value: 'terrazzo', label: '磨石子' },
  { value: 'slate', label: '墨韻夜盤' },
];

const isBoardTheme = (value: string | null): value is BoardTheme =>
  value === 'wood' || value === 'terrazzo' || value === 'slate';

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
  readonly theme: BoardTheme;
  readonly toggleTurned: () => void;
  readonly toggleMuted: () => void;
  readonly toggleConfirm: () => void;
  readonly setTheme: (theme: BoardTheme) => void;
}

/** Sound, confirmation and theme are remembered on this device; the orientation is per game. */
export function useBoardSettings(): BoardSettings {
  const [turned, setTurned] = useState(false);
  const [muted, toggleMuted] = useStoredFlag(MUTED_KEY);
  const [confirmMoves, toggleConfirm] = useStoredFlag(CONFIRM_KEY);
  const [theme, setThemeState] = useState<BoardTheme>(() => {
    const stored = storage.read(THEME_KEY);
    return isBoardTheme(stored) ? stored : 'wood';
  });

  useEffect(() => {
    document.documentElement.dataset.boardTheme = theme;
  }, [theme]);

  const setTheme = (next: BoardTheme) => {
    storage.write(THEME_KEY, next);
    setThemeState(next);
  };

  return {
    turned,
    muted,
    confirmMoves,
    theme,
    toggleTurned: () => setTurned(!turned),
    toggleMuted,
    toggleConfirm,
    setTheme,
  };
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
