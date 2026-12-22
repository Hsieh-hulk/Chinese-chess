import type { GameResult, Side } from '@xiangqi/rules';

export const SIDE_NAMES: Readonly<Record<Side, string>> = { red: '紅方', black: '黑方' };

const REASONS: Readonly<Record<GameResult['reason'], string>> = {
  checkmate: '將死',
  stalemate: '困斃',
  'perpetual-check': '對方長將',
  'perpetual-chase': '對方長捉',
  repetition: '局面重複三次',
  'move-limit': '六十回合無吃子',
  'insufficient-material': '雙方皆無進攻子力',
};

export const resultHeadline = (result: GameResult): string =>
  result.winner ? `${SIDE_NAMES[result.winner]}獲勝` : '和棋';

export const resultReason = (result: GameResult): string => REASONS[result.reason];
