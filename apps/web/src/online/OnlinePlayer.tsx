import { readClock, type ClockReading, type WatchSnapshot } from '@xiangqi/protocol';
import type { Side } from '@xiangqi/rules';
import { SIDE_NAMES } from '../labels.ts';
import { PlayerBar } from '../PlayerBar.tsx';
import { formatClock } from './formatClock.ts';

const LOW_TIME_MS = 10_000;

const secondsUntil = (ms: number): number => Math.max(0, Math.ceil(ms / 1000));

function clockNote(reading: ClockReading, isActive: boolean): string {
  if (reading.phase === 'byoyomi') return `讀秒，剩 ${reading.periodsLeft} 次`;
  return isActive ? `步時 ${secondsUntil(reading.remainingMs)} 秒` : '等待對方';
}

interface OnlinePlayerProps {
  readonly room: WatchSnapshot;
  /** The side of the person looking, if playing. */
  readonly you?: Side;
  readonly side: Side;
  readonly serverNow: number;
}

export function OnlinePlayer({ room, side, you, serverNow }: OnlinePlayerProps) {
  const player = room.players[side];
  const isPlaying = room.status === 'playing';
  const isActive = isPlaying && (room.moves.length % 2 === 0 ? 'red' : 'black') === side;
  const reading = readClock(room.clocks[side], room.control, isActive ? serverNow - room.turnStartedAt : 0);
  const absentUntil = player?.absentUntil ?? null;
  const isLow = isActive && reading.remainingMs <= LOW_TIME_MS;
  const presentNote = isPlaying ? clockNote(reading, isActive) : '';
  const rating = player?.rating == null ? '' : `${player.rating} 分`;
  const absentNote = isPlaying ? `斷線，等待重連 ${secondsUntil((absentUntil ?? 0) - serverNow)} 秒` : '已離開';

  return (
    <PlayerBar
      side={side}
      name={`${player?.name ?? SIDE_NAMES[side]}${you === side ? '（你）' : ''}`}
      note={[rating, absentUntil === null ? presentNote : absentNote].filter(Boolean).join('，')}
      isActive={isActive}
      isUrgent={absentUntil !== null || isLow}
    >
      <span className={isLow ? 'clock is-urgent' : 'clock'} role="timer">
        {formatClock(reading.phase === 'byoyomi' ? reading.remainingMs : reading.mainLeft)}
      </span>
    </PlayerBar>
  );
}
