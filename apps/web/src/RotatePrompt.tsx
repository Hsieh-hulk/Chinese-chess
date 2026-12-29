/** Full-screen overlay asking mobile/tablet portrait users to rotate to landscape. */
export function RotatePrompt() {
  return (
    <div className="rotate-prompt" role="dialog" aria-modal="true" aria-labelledby="rotate-prompt-title">
      <div className="rotate-prompt-card">
        <svg className="rotate-prompt-icon" viewBox="0 0 64 64" aria-hidden="true">
          <rect x="20" y="10" width="24" height="44" rx="4" fill="none" stroke="currentColor" strokeWidth="3" />
          <circle cx="32" cy="47" r="2" fill="currentColor" />
          <path d="M12 28a20 20 0 0 1 6-14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M12 18v10h10" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <h2 id="rotate-prompt-title">請將裝置轉為橫向</h2>
        <p>暗棋採用 8×4 橫向大棋盤，請將手機或平板橫放開始對弈。</p>
        <p className="rotate-prompt-tip">若畫面未自動旋轉，請先關閉系統控制中心的「直向鎖定」。</p>
      </div>
    </div>
  );
}
