'use client';

import { createContext, useContext, useState, useCallback, useMemo, ReactNode } from 'react';
import type { PreferenceContract } from '@decidarr/api-contracts';
import { userPreferencesApi } from '@/lib/api';
import { useAuth } from './AuthContext';

type PreferenceChanges = Parameters<typeof userPreferencesApi.update>[0];

/**
 * The one copy of the signed-in person's preferences in the web app. They arrive with the
 * signed-in user reply; a save replaces them with what the server stored.
 */
interface PreferencesContextType {
  /** Null until they have arrived, and while nobody is signed in. */
  preferences: PreferenceContract | null;
  /** Rejects, changing nothing, when the server does not store them. */
  save: (changes: PreferenceChanges) => Promise<void>;
}

const PreferencesContext = createContext<PreferencesContextType | null>(null);

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const { preferences: loaded } = useAuth();
  // Tied to the load it followed, so signing out or in again drops it.
  const [saved, setSaved] = useState<{ after: PreferenceContract; preferences: PreferenceContract } | null>(null);
  const preferences = saved && saved.after === loaded ? saved.preferences : loaded;

  const save = useCallback(
    async (changes: PreferenceChanges) => {
      const reply = await userPreferencesApi.update(changes);
      if (loaded) setSaved({ after: loaded, preferences: reply.preferences });
    },
    [loaded]
  );

  const value = useMemo(() => ({ preferences, save }), [preferences, save]);

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences() {
  const context = useContext(PreferencesContext);
  if (!context) {
    throw new Error('usePreferences must be used within a PreferencesProvider');
  }
  return context;
}
