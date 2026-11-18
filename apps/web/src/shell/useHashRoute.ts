import { useSyncExternalStore } from 'react';

// Hash routing for the shell (`#/<item>`), no router package. The server snapshot is empty, so
// a server render (and the Vitest renderToString tests) shows the default item.

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

function getSnapshot(): string {
  return window.location.hash;
}

function getServerSnapshot(): string {
  return '';
}

/** The current location hash, such as "#/capar"; updates on every hashchange. */
export function useHashRoute(): string {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
