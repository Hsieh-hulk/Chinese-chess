import { useSyncExternalStore, type MouseEvent, type ReactNode } from 'react';

export type Route =
  | { readonly page: 'home' }
  | { readonly page: 'local' }
  | { readonly page: 'room'; readonly code: string };

export function parseRoute(path: string): Route {
  if (path === '/local') return { page: 'local' };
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

export function navigate(path: string): void {
  window.history.pushState(null, '', path);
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
