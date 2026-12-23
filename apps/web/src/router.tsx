import { useSyncExternalStore, type MouseEvent, type ReactNode } from 'react';

export type Route =
  | { readonly page: 'home' }
  | { readonly page: 'local' }
  | { readonly page: 'computer' }
  | { readonly page: 'dark' }
  | { readonly page: 'dark-computer' }
  | { readonly page: 'privacy' }
  | { readonly page: 'ranked' }
  | { readonly page: 'me' }
  | { readonly page: 'watch-list' }
  | { readonly page: 'watch'; readonly code: string }
  | { readonly page: 'match'; readonly id: string }
  | { readonly page: 'room'; readonly code: string };

export function parseRoute(path: string): Route {
  if (path === '/local') return { page: 'local' };
  if (path === '/computer') return { page: 'computer' };
  if (path === '/dark') return { page: 'dark' };
  if (path === '/dark/computer') return { page: 'dark-computer' };
  if (path === '/privacy') return { page: 'privacy' };
  if (path === '/ranked') return { page: 'ranked' };
  if (path === '/me') return { page: 'me' };
  if (path === '/watch') return { page: 'watch-list' };
  const watched = /^\/watch\/(\d{6})$/.exec(path)?.[1];
  if (watched) return { page: 'watch', code: watched };
  const id = /^\/match\/([0-9a-f-]{36})$/.exec(path)?.[1];
  if (id) return { page: 'match', id };
  const code = /^\/room\/(\d{6})$/.exec(path)?.[1];
  return code ? { page: 'room', code } : { page: 'home' };
}

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('popstate', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('popstate', listener);
  };
}

/** `replace` leaves the current page out of the history, so that Back does not return to it. */
export function navigate(path: string, { replace = false } = {}): void {
  if (replace) window.history.replaceState(null, '', path);
  else window.history.pushState(null, '', path);
  listeners.forEach((listener) => listener());
}

export const useRoute = (): Route => parseRoute(useSyncExternalStore(subscribe, () => window.location.pathname));

export function Link({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  const handleClick = (event: MouseEvent) => {
    // Leave new tabs and windows to the browser.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(to);
  };
  return <a href={to} className={className} onClick={handleClick}>{children}</a>;
}
