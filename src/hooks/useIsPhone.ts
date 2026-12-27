'use client';

import { useSyncExternalStore } from 'react';

/** Below Tailwind's `lg`: the layout where setup, history and the machine take turns on one screen. */
const QUERY = '(max-width: 1023px)';

function subscribe(onChange: () => void) {
  const query = window.matchMedia(QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

export function useIsPhone(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false
  );
}
