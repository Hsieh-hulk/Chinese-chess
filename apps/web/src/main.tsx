import '@fontsource/lxgw-wenkai-tc/700.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { createConnection } from './online/connection.ts';
import { createCuePlayer } from './sound/cuePlayer.ts';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

const connection = createConnection();
const playCue = createCuePlayer();

const warmUpAudio = () => {
  window.removeEventListener('click', warmUpAudio, true);
  window.removeEventListener('keydown', warmUpAudio, true);
  try {
    if (localStorage.getItem('xiangqi-muted') === '1') return;
  } catch {
    // Proceed when storage is unavailable.
  }
  playCue.warmUp();
};
window.addEventListener('click', warmUpAudio, { capture: true, passive: true });
window.addEventListener('keydown', warmUpAudio, { capture: true, passive: true });

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
  });
}

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      <App connection={connection} playCue={playCue} />
    </ErrorBoundary>
  </StrictMode>,
);
