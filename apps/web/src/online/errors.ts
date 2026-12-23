import type { RequestError } from './connection.ts';

const MESSAGES: Readonly<Record<RequestError, string>> = {
  timeout: '連不上伺服器，請檢查網路後再試一次。',
  'bad-request': '這個操作無法處理，請重新整理頁面。',
  'server-error': '伺服器發生問題，請稍後再試。',
  'too-many-requests': '操作太頻繁，請稍等幾秒再試。',
  'room-not-found': '找不到這個房間。房號可能打錯，或房間已經關閉。',
  'room-full': '房間已滿，兩位玩家都到齊了。',
  'not-in-room': '你不在這個房間裡，請重新加入。',
  'is-playing': '這是你自己的對局。',
  'too-many-games': '你還有 3 局沒下完，請先完成其中一局。',
  'not-in-ranked': '排位賽不能悔棋，也不能直接再來一局。',
  'not-in-dark': '暗棋不能悔棋，因為翻開的棋子已經看過了。',
  'match-not-found': '找不到這局棋，連結可能不完整。',
  'not-playing': '這局已經結束。',
  'not-finished': '這局還沒結束，不能再來一局。',
  'not-your-turn': '還沒輪到你。',
  'illegal-move': '這步棋不合規則。',
  'out-of-date': '局面已經改變，這步棋沒有走出，請重新走棋。',
  'offer-pending': '還有一個請求等待回覆。',
  'offer-declined': '對方已經拒絕。走一步棋後才能再提出。',
  'rematch-declined': '對方這次不想再來一局。',
  'no-offer': '這個請求已經失效。',
  'nothing-to-undo': '你還沒有走棋，沒有可以悔的棋。',
};

export const errorMessage = (error: RequestError): string => MESSAGES[error];
