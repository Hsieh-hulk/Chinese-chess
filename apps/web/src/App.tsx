import { useEffect } from 'react';
import { DarkComputerPage } from './dark/DarkComputerPage.tsx';
import { DarkLocalGame } from './dark/DarkLocalGame.tsx';
import { Home } from './Home.tsx';
import { LocalGame } from './LocalGame.tsx';
import type { Connection } from './online/connection.ts';
import { OnlineRoom } from './online/OnlineRoom.tsx';
import { ComputerPage } from './pages/ComputerPage.tsx';
import { Me } from './pages/Me.tsx';
import { Privacy } from './pages/Privacy.tsx';
import { Ranked } from './pages/Ranked.tsx';
import { Replay } from './pages/Replay.tsx';
import { Watch } from './pages/Watch.tsx';
import { WatchList } from './pages/WatchList.tsx';
import { hashPath, HashRouting, navigate, useRoute } from './router.tsx';
import { RotatePrompt } from './RotatePrompt.tsx';
import { STATIC_ONLY } from './site.ts';
import type { Cue } from './sound/cues.ts';

const LAUNCH_KEY = 'xiangqi-pwa-launched';

function isStandaloneDisplay(): boolean {
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const mediaStandalone = typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
  return iosStandalone || mediaStandalone;
}

interface AppProps {
  readonly connection: Connection;
  readonly playCue?: (cue: Cue) => void;
  readonly staticOnly?: boolean;
}

export function App({ connection, playCue, staticOnly = STATIC_ONLY }: AppProps) {
  const route = useRoute(staticOnly);

  useEffect(() => {
    if (!staticOnly || !isStandaloneDisplay()) return;
    try {
      if (sessionStorage.getItem(LAUNCH_KEY) === '1') return;
      sessionStorage.setItem(LAUNCH_KEY, '1');
    } catch {
      return;
    }
    if (hashPath(window.location.hash) !== '/') {
      navigate('/', { replace: true, useHash: true });
    }
  }, [staticOnly]);
  const renderPage = () => {
    if (route.page === 'local') return <LocalGame sessionKey="xiangqi-local" playCue={playCue} />;
    if (route.page === 'computer') return <ComputerPage playCue={playCue} />;
    if (route.page === 'dark') return <DarkLocalGame sessionKey="dark-local" playCue={playCue} />;
    if (route.page === 'dark-computer') return <DarkComputerPage playCue={playCue} />;
    if (staticOnly) return <Home connection={connection} staticOnly={staticOnly} />;
    switch (route.page) {
      case 'room':
        return <OnlineRoom key={route.code} connection={connection} code={route.code} playCue={playCue} />;
      case 'privacy':
        return <Privacy />;
      case 'ranked':
        return <Ranked connection={connection} />;
      case 'watch-list':
        return <WatchList connection={connection} />;
      case 'watch':
        return <Watch key={route.code} connection={connection} code={route.code} playCue={playCue} />;
      case 'me':
        return <Me connection={connection} />;
      case 'match':
        return <Replay key={route.id} connection={connection} id={route.id} playCue={playCue} />;
      case 'home':
        return <Home connection={connection} staticOnly={staticOnly} />;
    }
  };
  const showRotatePrompt = staticOnly || route.page === 'dark' || route.page === 'dark-computer';
  return (
    <HashRouting.Provider value={staticOnly}>
      {renderPage()}
      {showRotatePrompt && <RotatePrompt />}
    </HashRouting.Provider>
  );
}
