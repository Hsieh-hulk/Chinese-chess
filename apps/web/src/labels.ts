import type { MatchResult } from '@xiangqi/protocol';
import { DARK_IDLE_LIMIT_PLIES, type Side } from '@xiangqi/rules';

export const SIDE_NAMES: Readonly<Record<Side, string>> = { red: '紅方', black: '黑方' };

/** In dark chess the seats are told apart by who begins, until the first flip gives them colours. */
export const SEAT_NAMES: Readonly<Record<Side, string>> = { red: '先手', black: '後手' };

/** Rating points with an explicit sign. */
export const signed = (points: number): string => (points < 0 ? `−${-points}` : `+${points}`);

const REASONS: Readonly<Record<MatchResult['reason'], string>> = {
  checkmate: '將死',
  stalemate: '困斃',
  'perpetual-check': '長將判負',
  'perpetual-chase': '長捉判負',
  repetition: '局面重複三次',
  'move-limit': '六十回合無吃子',
  'insufficient-material': '雙方皆無進攻子力',
  'all-captured': '對方棋子全被吃光',
  'idle-limit': `連續 ${DARK_IDLE_LIMIT_PLIES} 步沒有翻棋或吃子`,
  timeout: '超時判負',
  resign: '認輸',
  agreement: '雙方同意和棋',
  abandoned: '斷線逾時',
};

export const resultHeadline = (result: MatchResult): string =>
  result.winner ? `${SIDE_NAMES[result.winner]}獲勝` : '和棋';

export const resultReason = (result: MatchResult): string => REASONS[result.reason];
