import React, { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { syncApi } from '@/api/client';
import { useAuth } from '@/auth/AuthProvider';
import { getSyncState, saveBootstrapData, setSyncState } from '@/db/database';
import {
  getConflictCount,
  getPendingCount,
  getPendingMutations,
  removeMutation,
  updateMutationStatus,
} from '@/sync/queue';
import { createSyncEngine, type SyncSnapshot } from '@/sync/engine';

interface SyncContextValue extends SyncSnapshot {
  syncNow: () => Promise<void>;
}

const SyncContext = createContext<SyncContextValue | null>(null);

/** Passes events to the sync engine and shows its state; the rules are all in `engine.ts`. */
export function SyncProvider({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  const authRef = useRef(auth);
  authRef.current = auth;

  const [engine] = useState(() =>
    createSyncEngine({
      api: syncApi,
      storage: {
        getSyncState,
        setSyncState,
        saveBootstrapData,
        getPendingMutations,
        getPendingCount,
        getConflictCount,
        removeMutation,
        updateMutationStatus,
      },
      now: () => new Date(),
      getAccessToken: () => authRef.current.getValidAccessToken(),
      onSignInRequired: () => authRef.current.endSession(),
    })
  );
  const snapshot = useSyncExternalStore(engine.subscribe, engine.getSnapshot);

  useEffect(() => {
    void engine.setOnline(auth.isOnline);
  }, [engine, auth.isOnline]);

  // Opening the app again is a reason to sync, as starting it is.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void engine.syncNow();
    });
    return () => subscription.remove();
  }, [engine]);

  const userId = auth.user?.id;
  useEffect(() => {
    if (auth.state === 'bootstrapping' && userId) {
      void engine.signedIn();
    } else if (auth.state === 'signed_out' || auth.state === 'authorizing') {
      engine.signedOut();
    }
  }, [engine, auth.state, userId]);

  const state =
    auth.state === 'signed_out' || auth.state === 'authorizing' || auth.state === 'reauth_required'
      ? auth.state
      : snapshot.state;

  const value = useMemo(
    () => ({ ...snapshot, state, syncNow: engine.syncNow }),
    [snapshot, state, engine]
  );

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync() {
  const ctx = useContext(SyncContext);
  if (!ctx) throw new Error('useSync must be used within SyncProvider');
  return ctx;
}
