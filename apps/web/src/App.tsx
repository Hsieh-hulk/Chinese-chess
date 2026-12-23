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
import { useRoute } from './router.tsx';
import type { Cue } from './sound/cues.ts';

interface AppProps {
  readonly connection: Connection;
  readonly playCue?: (cue: Cue) => void;
}

export function App({ connection, playCue }: AppProps) {
  const route = useRoute();
  switch (route.page) {
    case 'local':
      return <LocalGame playCue={playCue} />;
    case 'room':
      return <OnlineRoom key={route.code} connection={connection} code={route.code} playCue={playCue} />;
    case 'computer':
      return <ComputerPage playCue={playCue} />;
    case 'dark':
      return <DarkLocalGame playCue={playCue} />;
    case 'dark-computer':
      return <DarkComputerPage playCue={playCue} />;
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
      return <Home connection={connection} />;
  }
}
