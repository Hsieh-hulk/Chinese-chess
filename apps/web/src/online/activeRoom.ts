import type { RoomSnapshot } from '@xiangqi/protocol';
import { storage } from '../storage.ts';

const KEY = 'xiangqi-active-room';

/** Code of a game this player left unfinished, so that the lobby can offer the way back. */
export function readActiveRoom(): string | null {
  const code = storage.read(KEY);
  return code && /^\d{6}$/.test(code) ? code : null;
}

/** For a change of player, whose games are others. */
export const rememberNoRoom = (): void => storage.write(KEY, null);

export function rememberRoom(code: string, status: RoomSnapshot['status'] | 'gone'): void {
  if (status === 'playing') storage.write(KEY, code);
  else if (readActiveRoom() === code) storage.write(KEY, null);
}
