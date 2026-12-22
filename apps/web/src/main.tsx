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

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      <App connection={connection} playCue={playCue} />
    </ErrorBoundary>
  </StrictMode>,
);
