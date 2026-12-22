/** Everything that can be said. There is no free text, so there is nothing to moderate. */
export const PLAYER_PHRASES = {
  greeting: '請多指教',
  nice: '好棋！',
  hurry: '快點吧，我等得花兒都謝了',
  thinking: '讓我想一想',
  oops: '哎呀，走錯了',
  thanks: '承讓了',
  admire: '佩服佩服',
} as const;

export const WATCHER_PHRASES = {
  brilliant: '這步妙！',
  pity: '可惜了',
  tense: '局勢緊張',
  attack: '要進攻了',
  careful: '小心有詐',
  cheer: '加油！',
} as const;

export type PlayerPhrase = keyof typeof PLAYER_PHRASES;
export type WatcherPhrase = keyof typeof WATCHER_PHRASES;
export type Phrase = PlayerPhrase | WatcherPhrase;

export const phraseText = (phrase: Phrase): string => ({ ...PLAYER_PHRASES, ...WATCHER_PHRASES })[phrase];
