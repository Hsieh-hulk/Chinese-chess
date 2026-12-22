import { Component, type ReactNode } from 'react';

/** Shown instead of a blank page when something in the app has gone wrong. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { hasFailed: boolean }> {
  override state = { hasFailed: false };

  static getDerivedStateFromError() {
    return { hasFailed: true };
  }

  override componentDidCatch(error: unknown) {
    console.error('The page failed', error);
  }

  override render() {
    if (!this.state.hasFailed) return this.props.children;
    return (
      <main className="page">
        <h1>頁面發生問題</h1>
        <p>請重新整理。線上對局會接續，同一台裝置和電腦的對局則需要重新開始。</p>
        <div className="actions">
          <button type="button" className="is-primary" onClick={() => window.location.reload()}>重新整理</button>
        </div>
      </main>
    );
  }
}
