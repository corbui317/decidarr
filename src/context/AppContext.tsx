'use client';

import { createContext, useContext, useState, useEffect, useCallback, useMemo, ReactNode } from 'react';
import { settingsApi, SettingsStatusResponse } from '@/lib/api';

interface AppContextType {
  loading: boolean;
  /** The status check keeps failing; `loading` stays true. */
  unreachable: boolean;
  configured: boolean;
  status: SettingsStatusResponse | null;
  error: string | null;
  checkStatus: () => Promise<void>;
  setConfigured: (value: boolean) => void;
}

const AppContext = createContext<AppContextType | null>(null);

interface AppProviderProps {
  children: ReactNode;
}

export function AppProvider({ children }: AppProviderProps) {
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(false);
  const [status, setStatus] = useState<SettingsStatusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [failures, setFailures] = useState(0);

  const checkStatus = useCallback(async () => {
    try {
      setLoading(true);
      const data = await settingsApi.getStatus();
      setStatus(data);
      setConfigured(data.setupComplete);
      setError(null);
      setFailures(0);
      setLoading(false);
    } catch (err) {
      // An outage says nothing about whether setup is done, so stay loading and ask again.
      setError(err instanceof Error ? err.message : 'Failed to check app status');
      setFailures((n) => n + 1);
    }
  }, []);

  useEffect(() => {
    checkStatus();
  }, [checkStatus]);

  useEffect(() => {
    if (!failures) return;
    const retryTimer = setTimeout(checkStatus, 5_000);
    return () => clearTimeout(retryTimer);
  }, [failures, checkStatus]);

  const value = useMemo(
    () => ({
      loading,
      unreachable: failures > 0,
      configured,
      status,
      error,
      checkStatus,
      setConfigured,
    }),
    [loading, failures, configured, status, error, checkStatus]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
}
