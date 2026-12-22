import '@fontsource/lxgw-wenkai-tc/700.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { LocalGame } from './LocalGame.tsx';
import { createCuePlayer } from './sound/cuePlayer.ts';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <LocalGame playCue={createCuePlayer()} />
  </StrictMode>,
);
