import { DEFAULT_FILTERS, type Filters, type MediaType } from '@decidarr/api-contracts';

const KEY = 'decidarr:setup';

export interface RememberedSetup {
  libraries: string[];
  mediaType: MediaType;
  filters: Filters;
}

/** What this device chose last time, or null when nothing usable is stored. */
export function readRememberedSetup(): RememberedSetup | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw) as Partial<RememberedSetup> | null;
    if (!stored || typeof stored !== 'object') return null;
    const libraries = Array.isArray(stored.libraries)
      ? stored.libraries.filter((id): id is string => typeof id === 'string')
      : [];
    if (libraries.length === 0) return null;
    const mediaType: MediaType = stored.mediaType === 'show' ? 'show' : 'movie';
    const filters =
      stored.filters && typeof stored.filters === 'object' && Array.isArray(stored.filters.genres)
        ? ({ ...DEFAULT_FILTERS, ...stored.filters } as Filters)
        : DEFAULT_FILTERS;
    return { libraries, mediaType, filters };
  } catch {
    return null;
  }
}

/** With no library chosen there is nothing worth remembering, so the key is cleared. */
export function writeRememberedSetup(setup: RememberedSetup): void {
  if (typeof window === 'undefined') return;
  try {
    if (setup.libraries.length === 0) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, JSON.stringify(setup));
  } catch {
    // Storage can be unavailable (private mode): the setup is then simply not remembered.
  }
}
