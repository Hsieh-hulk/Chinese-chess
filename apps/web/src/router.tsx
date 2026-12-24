import { createContext, useContext, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react';
import { STATIC_ONLY } from './site.ts';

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

/** Extracts a route path from a URL hash like `#/computer`, defaulting to `/`. */
export function hashPath(hash: string): string {
  const stripped = hash.startsWith('#') ? hash.slice(1) : hash;
  return stripped.startsWith('/') ? stripped : '/';
}

export const HashRouting = createContext(STATIC_ONLY);

export const routeHref = (path: string, useHash = STATIC_ONLY): string => (useHash ? `#${path}` : path);

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('popstate', listener);
  window.addEventListener('hashchange', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('popstate', listener);
    window.removeEventListener('hashchange', listener);
  };
}

/** `replace` leaves the current page out of the history, so that Back does not return to it. */
export function navigate(path: string, { replace = false, useHash = STATIC_ONLY } = {}): void {
  const target = routeHref(path, useHash);
  if (replace) window.history.replaceState(null, '', target);
  else window.history.pushState(null, '', target);
  listeners.forEach((listener) => listener());
}

export const useRoute = (useHash = STATIC_ONLY): Route =>
  parseRoute(useSyncExternalStore(subscribe, () => (useHash ? hashPath(window.location.hash) : window.location.pathname)));

export function Link({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  const useHash = useContext(HashRouting);
  const handleClick = (event: MouseEvent) => {
    // Leave new tabs and windows to the browser.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(to, { useHash });
  };
  return <a href={routeHref(to, useHash)} className={className} onClick={handleClick}>{children}</a>;
}
