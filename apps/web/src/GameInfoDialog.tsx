import type { Variant } from '@xiangqi/protocol';
import { DARK_IDLE_LIMIT_PLIES, type DarkGame, type PieceType } from '@xiangqi/rules';
import { BOARD_THEMES, type BoardSettings } from './boardSettings.tsx';
import { ModalDialog } from './ModalDialog.tsx';
import { TURN_SECOND_OPTIONS } from './turnTimer.ts';

export interface DarkRemainingRow {
  readonly type: PieceType;
  readonly redLabel: string;
  readonly blackLabel: string;
  readonly redUp: number;
  readonly redHidden: number;
  readonly blackUp: number;
  readonly blackHidden: number;
}

const DARK_ROWS: readonly { readonly type: PieceType; readonly redLabel: string; readonly blackLabel: string }[] = [
  { type: 'king', redLabel: '帥', blackLabel: '將' },
  { type: 'advisor', redLabel: '仕', blackLabel: '士' },
  { type: 'elephant', redLabel: '相', blackLabel: '象' },
  { type: 'rook', redLabel: '俥', blackLabel: '車' },
  { type: 'horse', redLabel: '傌', blackLabel: '馬' },
  { type: 'cannon', redLabel: '炮', blackLabel: '包' },
  { type: 'pawn', redLabel: '兵', blackLabel: '卒' },
];

/** Counts strictly public remaining pieces per side and rank (never reads face-down positions). */
export function remainingDarkPieces(game: Pick<DarkGame, 'position'>): DarkRemainingRow[] {
  const counts = new Map<string, number>();
  const bump = (key: string) => counts.set(key, (counts.get(key) ?? 0) + 1);

  for (const cell of game.position.board) {
    if (!cell || cell === 'hidden') continue;
    bump(`${cell.side}:${cell.type}:up`);
  }
  for (const piece of game.position.hidden) {
    bump(`${piece.side}:${piece.type}:hidden`);
  }

  return DARK_ROWS.map(({ type, redLabel, blackLabel }) => ({
    type,
    redLabel,
    blackLabel,
    redUp: counts.get(`red:${type}:up`) ?? 0,
    redHidden: counts.get(`red:${type}:hidden`) ?? 0,
    blackUp: counts.get(`black:${type}:up`) ?? 0,
    blackHidden: counts.get(`black:${type}:hidden`) ?? 0,
  }));
}

interface GameInfoDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly variant: Variant;
  readonly settings: BoardSettings;
  readonly darkGame?: DarkGame;
  readonly turnSeconds?: number;
  readonly onTurnSecondsChange?: (seconds: number) => void;
}

const formatCount = (up: number, hidden: number): string => {
  const total = up + hidden;
  if (total === 0) return '0';
  return hidden > 0 ? `${total}（未翻 ${hidden}）` : `${total}`;
};

export function GameInfoDialog({
  open,
  onClose,
  variant,
  settings,
  darkGame,
  turnSeconds,
  onTurnSecondsChange,
}: GameInfoDialogProps) {
  const isDark = variant === 'dark';
  const rows = isDark && darkGame ? remainingDarkPieces(darkGame) : [];

  return (
    <ModalDialog
      open={open}
      title={isDark ? '記牌與設定' : '規則與設定'}
      onClose={onClose}
    >
      {isDark && darkGame && (
        <section className="dialog-section" aria-label="存活棋子統計">
          <h3>存活棋子統計</h3>
          <table className="piece-tracker-table">
            <thead>
              <tr>
                <th scope="col">棋子</th>
                <th scope="col">紅方存活</th>
                <th scope="col">黑方存活</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const isBothGone = row.redUp + row.redHidden === 0 && row.blackUp + row.blackHidden === 0;
                return (
                  <tr key={row.type} className={isBothGone ? 'is-depleted' : undefined}>
                    <th scope="row">
                      <span className="tracker-red">{row.redLabel}</span>
                      {' / '}
                      <span className="tracker-black">{row.blackLabel}</span>
                    </th>
                    <td className="tracker-red">{formatCount(row.redUp, row.redHidden)}</td>
                    <td className="tracker-black">{formatCount(row.blackUp, row.blackHidden)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      <section className="dialog-section" aria-label="規則說明">
        <h3>{isDark ? '暗棋大小與規則' : '象棋規則要點'}</h3>
        {isDark ? (
          <ul className="rules-list">
            <li>大小順序：帥 &gt; 仕 &gt; 相 &gt; 俥 &gt; 傌 &gt; 炮 &gt; 兵（同級可互吃）。</li>
            <li>兵（卒）可吃將（帥）；將（帥）不可吃兵（卒）。</li>
            <li>炮（包）須隔一子吃任意明子（中間可為蓋子），不可吃相鄰棋子。</li>
            <li>連續 {DARK_IDLE_LIMIT_PLIES} 步無翻棋或吃子，或相同局面重複三次，皆判和棋。</li>
          </ul>
        ) : (
          <ul className="rules-list">
            <li>將死或困斃（無合法步可走）皆判負。</li>
            <li>禁止送將與將帥照面（飛將）。</li>
            <li>同一局面第三次出現時，單方長將或長捉判負，其餘判和。</li>
            <li>連續 60 回合（120 步）無吃子判和。</li>
            <li>支援點選或拖曳走棋；終局後可點擊棋譜或按方向鍵復盤。</li>
          </ul>
        )}
      </section>

      <section className="dialog-section" aria-label="棋盤風格">
        <h3>棋盤風格</h3>
        <div className="theme-grid" role="group" aria-label="選擇棋盤風格">
          {BOARD_THEMES.map((option) => (
            <button
              key={option.value}
              type="button"
              className={settings.theme === option.value ? 'is-primary' : undefined}
              aria-pressed={settings.theme === option.value}
              onClick={() => settings.setTheme(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </section>

      {onTurnSecondsChange && (
        <section className="dialog-section" aria-label="步時設定">
          <h3>步時設定</h3>
          <div className="theme-grid" role="group" aria-label="選擇步時">
            {TURN_SECOND_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={turnSeconds === option.value ? 'is-primary' : undefined}
                aria-pressed={turnSeconds === option.value}
                onClick={() => onTurnSecondsChange(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </section>
      )}
    </ModalDialog>
  );
}
