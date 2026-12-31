import type { RoomSnapshot } from '@xiangqi/protocol';
import { useState } from 'react';
import { SEAT_NAMES, SIDE_NAMES } from '../labels.ts';
import { Link } from '../router.tsx';

const describeControl = ({ mainMs, stepMs, byoyomiMs, periods }: RoomSnapshot['control']): string =>
  `局時 ${mainMs / 60_000} 分，步時 ${stepMs / 1000} 秒，讀秒 ${byoyomiMs / 1000} 秒 ${periods} 次`;

export function WaitingRoom({ room }: { room: RoomSnapshot }) {
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  const [codeCopied, setCodeCopied] = useState<'no' | 'yes' | 'failed'>('no');
  const link = `${window.location.origin}/room/${room.code}`;
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied('yes');
      setCodeCopied('no');
    } catch (error) {
      console.warn('Cannot use the clipboard', error);
      setCopied('failed');
    }
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(room.code);
      setCodeCopied('yes');
      setCopied('no');
    } catch (error) {
      console.warn('Cannot use the clipboard', error);
      setCodeCopied('failed');
    }
  };

  const share = async () => {
    try {
      await navigator.share({
        title: room.variant === 'dark' ? '暗棋對戰邀請' : '象棋對戰邀請',
        text: `來下一局${room.variant === 'dark' ? '暗棋' : '象棋'}，房號 ${room.code}`,
        url: link,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      console.warn('Cannot share invite link', error);
    }
  };

  return (
    <main className="page">
      <h1>等待對手</h1>
      <p>把房號或連結傳給朋友，對方加入後立刻開局。</p>
      <p className="room-code">{`${room.code.slice(0, 3)} ${room.code.slice(3)}`}</p>
      <div className="actions">
        <button type="button" className="is-primary" onClick={() => void copy()}>
          {copied === 'yes' ? '已複製邀請連結' : '複製邀請連結'}
        </button>
        <button type="button" onClick={() => void copyCode()}>
          {codeCopied === 'yes' ? '已複製房號' : '複製房號'}
        </button>
        {canShare && (
          <button type="button" onClick={() => void share()}>
            分享給朋友
          </button>
        )}
        <Link to="/" className="button">離開房間</Link>
      </div>
      {copied === 'failed' && <p role="alert" className="notice">無法自動複製，請手動複製：{link}</p>}
      {codeCopied === 'failed' && <p role="alert" className="notice">無法自動複製，請手動輸入房號：{room.code}</p>}
      <p className="room-terms">
        {room.variant === 'dark' ? `暗棋，你${SEAT_NAMES[room.you]}。` : `你執${SIDE_NAMES[room.you]}。`}
        {describeControl(room.control)}。
      </p>
    </main>
  );
}
