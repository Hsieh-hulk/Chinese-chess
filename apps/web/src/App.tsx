import { Home } from './Home.tsx';
import { LocalGame } from './LocalGame.tsx';
import type { Connection } from './online/connection.ts';
import { OnlineRoom } from './online/OnlineRoom.tsx';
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
    case 'home':
      return <Home connection={connection} />;
  }
}
