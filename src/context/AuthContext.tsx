'use client';

import { createContext, useContext, useState, useEffect, useCallback, useMemo, ReactNode } from 'react';
import { settingsApi, authApi, onAuthError, isAuthError, AuthUser } from '@/lib/api';
import type { PreferenceContract } from '@decidarr/api-contracts';

interface AuthContextType {
  user: AuthUser | null;
  /** As the signed-in user reply carried them. Read current values from PreferencesContext. */
  preferences: PreferenceContract | null;
  loading: boolean;
  /** The first check keeps failing for a reason other than a refused Session; `loading` stays true. */
  unreachable: boolean;
  error: string | null;
  login: () => Promise<void>;
  logout: () => Promise<void>;
  setAuthenticatedUser: (user: AuthUser, expiresAt: number) => void;
  isAuthenticated: boolean;
  isAdmin: boolean;
}

const LOAD_RETRY_MS = 5_000;
const REFRESH_RETRY_MS = 60_000;

const AuthContext = createContext<AuthContextType | null>(null);

interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [preferences, setPreferences] = useState<PreferenceContract | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [failures, setFailures] = useState(0);

  const checkAuth = useCallback(async () => {
    const signedOut = () => {
      setUser(null);
      setExpiresAt(null);
    };
    try {
      const status = await settingsApi.getStatus();

      if (!status.setupComplete) {
        signedOut();
      } else {
        const me = await authApi.getCurrentUser();
        setUser(me.user);
        setPreferences(me.preferences);
        setExpiresAt(me.expiresAt);
      }
    } catch (err) {
      // Only a refused Session signs anyone out. An outage keeps `loading` up and asks again.
      if (!isAuthError(err)) {
        setError(err instanceof Error ? err.message : 'Connection failed');
        setFailures((n) => n + 1);
        return;
      }
      signedOut();
    }
    setError(null);
    setFailures(0);
    setLoading(false);
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  useEffect(() => {
    if (!failures) return;
    const retryTimer = setTimeout(checkAuth, LOAD_RETRY_MS);
    return () => clearTimeout(retryTimer);
  }, [failures, checkAuth]);

  // A revoked session surfaces as a 401 on whichever call happens to run next, not
  // only /auth/me or the scheduled refresh; this clears the signed-in state from
  // any of them so the user lands in a clean signed-out state immediately.
  useEffect(() => {
    return onAuthError(() => {
      setUser(null);
      setExpiresAt(null);
    });
  }, []);

  // Silent refresh logic: refresh proactively 24h before expiry
  useEffect(() => {
    if (!user || !expiresAt) return;

    const REFRESH_THRESHOLD_MS = 24 * 60 * 60 * 1000; // 24 hours
    let refreshTimer: ReturnType<typeof setTimeout>;
    let pending = false;
    let pausedUntil = 0;
    let cancelled = false;

    const doRefresh = async () => {
      // Returning to the tab must not cut short the pause after a failure.
      if (pending || Date.now() < pausedUntil) return;
      pending = true;
      clearTimeout(refreshTimer);
      try {
        const response = await authApi.refreshSession();
        if (!cancelled) setExpiresAt(response.expiresAt);
      } catch (err) {
        if (cancelled) return;
        if (isAuthError(err)) {
          setUser(null);
          setExpiresAt(null);
        } else {
          pausedUntil = Date.now() + REFRESH_RETRY_MS;
          refreshTimer = setTimeout(doRefresh, REFRESH_RETRY_MS);
        }
      } finally {
        pending = false;
      }
    };

    // Refresh at expiresAt - 24h, or at once when less than that is left
    refreshTimer = setTimeout(doRefresh, Math.max(0, expiresAt - REFRESH_THRESHOLD_MS - Date.now()));

    // Re-check on visibility change (when user returns to tab)
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        const remaining = expiresAt - Date.now();
        if (remaining < REFRESH_THRESHOLD_MS) {
          doRefresh();
        }
      }
    };

    // Re-check on window focus
    const handleFocus = () => {
      const remaining = expiresAt - Date.now();
      if (remaining < REFRESH_THRESHOLD_MS) {
        doRefresh();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleFocus);

    return () => {
      cancelled = true;
      clearTimeout(refreshTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocus);
    };
  }, [user, expiresAt]);

  const login = useCallback(async () => {
    setLoading(true);
    setError(null);
    await checkAuth();
  }, [checkAuth]);

  const setAuthenticatedUser = useCallback((authUser: AuthUser, sessionExpiresAt: number) => {
    setUser(authUser);
    setExpiresAt(sessionExpiresAt);
    setError(null);
    // The sign-in reply carries no preferences: drop any earlier person's and load these.
    setPreferences(null);
    checkAuth();
  }, [checkAuth]);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // still clear local state
    }
    setUser(null);
    setExpiresAt(null);
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full reload clears all client state
    window.location.href = '/';
  }, []);

  const value = useMemo(
    () => ({
      user,
      preferences: user ? preferences : null,
      loading,
      unreachable: failures > 0,
      error,
      login,
      logout,
      setAuthenticatedUser,
      isAuthenticated: !!user,
      isAdmin: !!user?.isAdmin,
    }),
    [user, preferences, loading, failures, error, login, logout, setAuthenticatedUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
