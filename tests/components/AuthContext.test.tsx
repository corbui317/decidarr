import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { AuthProvider, useAuth } from '@/context/AuthContext';

const authErrorListeners = new Set<() => void>();

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  settingsApi: {
    getStatus: vi.fn(),
  },
  authApi: {
    getCurrentUser: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(),
    refreshSession: vi.fn(),
  },
  onAuthError: (listener: () => void) => {
    authErrorListeners.add(listener);
    return () => authErrorListeners.delete(listener);
  },
}));

import { settingsApi, authApi, AuthError, ApiError } from '@/lib/api';

/** Simulates some other, unrelated call (not /auth/me, not the scheduled refresh) hitting a 401. */
function fireAuthErrorFromElsewhere() {
  authErrorListeners.forEach((listener) => listener());
}

function AuthProbe() {
  const { user, loading, isAuthenticated, unreachable, setAuthenticatedUser } = useAuth();
  if (loading) return <div>{unreachable ? 'unreachable' : 'loading'}</div>;
  return (
    <div>
      <span data-testid="auth">{isAuthenticated ? 'yes' : 'no'}</span>
      <span data-testid="user">{user?.username ?? 'none'}</span>
      <button
        onClick={() =>
          setAuthenticatedUser({ id: 'user-2', username: 'signedin', isAdmin: false }, Date.now() + 7 * 24 * 60 * 60 * 1000)
        }
      >
        sign in
      </button>
    </div>
  );
}

describe('AuthContext', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authErrorListeners.clear();
  });

  it('signs out immediately when an unrelated call hits a 401 (revocation mid-session)', async () => {
    vi.mocked(settingsApi.getStatus).mockResolvedValue({
      setupComplete: true,
      hasPlexToken: true,
      hasPlexServer: true,
      hasTmdbKey: false,
      setupSecretRequired: false,
    });
    vi.mocked(authApi.getCurrentUser).mockResolvedValue({
      user: { id: 'user-1', username: 'testuser', isAdmin: false },
      preferences: { theme: 'dark', defaultMediaType: 'movie', tvSelectionMode: 'show' },
      expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>
    );
    await waitFor(() => expect(screen.getByTestId('auth')).toHaveTextContent('yes'));

    // A dashboard call unrelated to /auth/me or the scheduled refresh gets a 401.
    fireAuthErrorFromElsewhere();

    await waitFor(() => {
      expect(screen.getByTestId('auth')).toHaveTextContent('no');
      expect(screen.getByTestId('user')).toHaveTextContent('none');
    });
  });

  it('does not authenticate when setup incomplete', async () => {
    vi.mocked(settingsApi.getStatus).mockResolvedValue({
      setupComplete: false,
      hasPlexToken: false,
      hasPlexServer: false,
      hasTmdbKey: false,
      setupSecretRequired: false,
    });

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth')).toHaveTextContent('no');
    });
    expect(authApi.getCurrentUser).not.toHaveBeenCalled();
  });

  it('authenticates when session is valid', async () => {
    vi.mocked(settingsApi.getStatus).mockResolvedValue({
      setupComplete: true,
      hasPlexToken: true,
      hasPlexServer: true,
      hasTmdbKey: false,
      setupSecretRequired: false,
    });
    vi.mocked(authApi.getCurrentUser).mockResolvedValue({
      user: {
        id: 'user-1',
        username: 'testuser',
        isAdmin: false,
      },
      preferences: { theme: 'dark', defaultMediaType: 'movie', tvSelectionMode: 'show' },
      expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth')).toHaveTextContent('yes');
      expect(screen.getByTestId('user')).toHaveTextContent('testuser');
    });
  });

  it('does not trust plexUsername from status without valid session', async () => {
    vi.mocked(settingsApi.getStatus).mockResolvedValue({
      setupComplete: true,
      hasPlexToken: true,
      hasPlexServer: true,
      hasTmdbKey: false,
      setupSecretRequired: false,
    });
    vi.mocked(authApi.getCurrentUser).mockRejectedValue(new AuthError('Unauthorized'));

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth')).toHaveTextContent('no');
      expect(screen.getByTestId('user')).toHaveTextContent('none');
    });
  });

  describe('Silent session refresh', () => {
    const HOUR = 60 * 60 * 1000;
    const DAY = 24 * HOUR;
    const NOW = new Date('2026-01-10T12:00:00Z').getTime();

    beforeEach(() => {
      // shouldAdvanceTime lets Testing Library's own short timeouts run, while
      // the test still jumps days ahead explicitly.
      vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      vi.setSystemTime(NOW);
      vi.mocked(settingsApi.getStatus).mockResolvedValue({
        setupComplete: true,
        hasPlexToken: true,
        hasPlexServer: true,
        hasTmdbKey: false,
        setupSecretRequired: false,
      });
      vi.mocked(authApi.refreshSession).mockResolvedValue({ success: true, expiresAt: NOW + 7 * DAY });
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    async function renderSignedIn(expiresAt: number) {
      vi.mocked(authApi.getCurrentUser).mockResolvedValue({
        user: { id: 'user-1', username: 'testuser', isAdmin: false },
        preferences: { theme: 'dark', defaultMediaType: 'movie', tvSelectionMode: 'show' },
        expiresAt,
      });
      render(
        <AuthProvider>
          <AuthProbe />
        </AuthProvider>
      );
      await waitFor(() => expect(screen.getByTestId('auth')).toHaveTextContent('yes'));
    }

    it('refreshes at once when the session loads with less than 24h left', async () => {
      await renderSignedIn(NOW + 2 * HOUR);
      await waitFor(() => expect(authApi.refreshSession).toHaveBeenCalledTimes(1));
    });

    it('schedules the refresh for 24h before expiry', async () => {
      await renderSignedIn(NOW + 7 * DAY);

      await vi.advanceTimersByTimeAsync(6 * DAY - HOUR);
      expect(authApi.refreshSession).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(HOUR);
      expect(authApi.refreshSession).toHaveBeenCalledTimes(1);
    });

    it('refreshes when the tab becomes visible after the 24h threshold passed', async () => {
      await renderSignedIn(NOW + 7 * DAY);

      // The tab slept: the clock moved past expiry-24h but the timer never ran.
      vi.setSystemTime(NOW + 6 * DAY + HOUR);
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
      document.dispatchEvent(new Event('visibilitychange'));

      await waitFor(() => expect(authApi.refreshSession).toHaveBeenCalledTimes(1));
    });

    it('does not refresh on a visibility return well before the threshold', async () => {
      await renderSignedIn(NOW + 7 * DAY);

      vi.setSystemTime(NOW + DAY);
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
      document.dispatchEvent(new Event('visibilitychange'));

      expect(authApi.refreshSession).not.toHaveBeenCalled();
    });

    it('signs the user out when the refresh is answered with 401', async () => {
      vi.mocked(authApi.refreshSession).mockRejectedValue(new AuthError('Session expired'));
      await renderSignedIn(NOW + 7 * DAY);

      await vi.advanceTimersByTimeAsync(6 * DAY);

      await waitFor(() => expect(screen.getByTestId('auth')).toHaveTextContent('no'));
    });

    it.each([
      ['a server error', new ApiError('Integration unavailable', 503)],
      ['no answer at all', new TypeError('Failed to fetch')],
    ])('stays signed in and tries again later when the refresh meets %s', async (_name, failure) => {
      vi.mocked(authApi.refreshSession).mockRejectedValueOnce(failure);
      await renderSignedIn(NOW + 2 * HOUR);
      await waitFor(() => expect(authApi.refreshSession).toHaveBeenCalledTimes(1));
      expect(screen.getByTestId('auth')).toHaveTextContent('yes');

      await vi.advanceTimersByTimeAsync(30_000);
      window.dispatchEvent(new Event('focus'));
      expect(authApi.refreshSession).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(30_000);
      expect(authApi.refreshSession).toHaveBeenCalledTimes(2);
    });

    it('plans a refresh after a sign-in, without a reload', async () => {
      vi.mocked(authApi.getCurrentUser).mockRejectedValue(new AuthError('Unauthorized'));
      render(
        <AuthProvider>
          <AuthProbe />
        </AuthProvider>
      );
      await waitFor(() => expect(screen.getByTestId('auth')).toHaveTextContent('no'));

      act(() => screen.getByRole('button', { name: 'sign in' }).click());
      await vi.advanceTimersByTimeAsync(6 * DAY);

      expect(authApi.refreshSession).toHaveBeenCalledTimes(1);
    });

    it.each(['status', 'me'])('is not signed out when the first %s check fails on page load', async (which) => {
      const failure = new ApiError('Internal server error', 500);
      if (which === 'status') vi.mocked(settingsApi.getStatus).mockRejectedValueOnce(failure);
      vi.mocked(authApi.getCurrentUser).mockResolvedValue({
        user: { id: 'user-1', username: 'testuser', isAdmin: false },
        preferences: { theme: 'dark', defaultMediaType: 'movie', tvSelectionMode: 'show' },
        expiresAt: NOW + 7 * DAY,
      });
      if (which === 'me') vi.mocked(authApi.getCurrentUser).mockRejectedValueOnce(failure);

      render(
        <AuthProvider>
          <AuthProbe />
        </AuthProvider>
      );
      await waitFor(() => expect(screen.getByText('unreachable')).toBeInTheDocument());

      await vi.advanceTimersByTimeAsync(5_000);
      await waitFor(() => expect(screen.getByTestId('auth')).toHaveTextContent('yes'));
    });
  });
});
