import { vi, describe, it, expect, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { PreferencesProvider } from '@/context/PreferencesContext';
import { ThemeProvider } from '@/context/ThemeContext';
import AppearanceTab from '@/components/settings/AppearanceTab';

const listeners = new Set<() => void>();

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  settingsApi: { getStatus: vi.fn().mockResolvedValue({ setupComplete: true }) },
  authApi: { getCurrentUser: vi.fn(), logout: vi.fn(), refreshSession: vi.fn() },
  userPreferencesApi: { update: vi.fn() },
  onAuthError: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
}));

import { authApi, userPreferencesApi } from '@/lib/api';

const reply = (id: string, theme: 'dark' | 'vegas' | 'poker', animationStyle: 'slots' | 'wheel') => ({
  user: { id, username: id, isAdmin: false },
  preferences: { theme, animationStyle },
  expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
});

function Probe() {
  const { user, setAuthenticatedUser } = useAuth();
  return (
    <>
      <span data-testid="user">{user?.username ?? 'none'}</span>
      <button onClick={() => setAuthenticatedUser({ id: 'bo', username: 'bo', isAdmin: false }, Date.now() + 1e9)}>
        sign in as bo
      </button>
    </>
  );
}

const app = () =>
  render(
    <AuthProvider>
      <PreferencesProvider>
        <ThemeProvider>
          <Probe />
          <AppearanceTab />
        </ThemeProvider>
      </PreferencesProvider>
    </AuthProvider>
  );

const theme = () => document.documentElement.getAttribute('data-theme');
const style = () => screen.getByLabelText('Spin Animation') as HTMLSelectElement;

describe('Preferences', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listeners.clear();
    localStorage.clear();
    vi.mocked(authApi.getCurrentUser).mockResolvedValue(reply('al', 'vegas', 'wheel'));
  });

  it('asks for the signed-in person once and applies their theme', async () => {
    app();

    await waitFor(() => expect(theme()).toBe('vegas'));
    expect(await screen.findByLabelText('Spin Animation')).toHaveValue('wheel');
    expect(authApi.getCurrentUser).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('decidarr-theme')).toBe('vegas');
  });

  it('saves with one request and applies what the server stored', async () => {
    vi.mocked(userPreferencesApi.update).mockResolvedValue({
      success: true,
      preferences: { theme: 'poker', animationStyle: 'slots' },
    });
    app();
    await screen.findByLabelText('Spin Animation');

    await userEvent.selectOptions(style(), 'slots');
    await userEvent.click(screen.getByRole('button', { name: 'Save Preferences' }));

    await waitFor(() => expect(theme()).toBe('poker'));
    // Only what was changed is sent, so a choice made on another device survives.
    expect(vi.mocked(userPreferencesApi.update).mock.calls).toEqual([[{ animationStyle: 'slots' }]]);
  });

  it('changes nothing when a save fails', async () => {
    vi.mocked(userPreferencesApi.update).mockRejectedValue(new Error('Preferences store is down'));
    app();
    await screen.findByLabelText('Spin Animation');

    await userEvent.click(screen.getByRole('button', { name: /Underground Poker/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Save Preferences' }));

    expect(await screen.findByText('Preferences store is down')).toBeInTheDocument();
    expect(theme()).toBe('vegas');
  });

  it('gives the next person to sign in their own preferences', async () => {
    app();
    await waitFor(() => expect(theme()).toBe('vegas'));

    listeners.forEach((signOut) => signOut());
    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('none'));
    // The sign-in page keeps the last theme used in this browser.
    expect(theme()).toBe('vegas');

    vi.mocked(authApi.getCurrentUser).mockResolvedValue(reply('bo', 'poker', 'slots'));
    await userEvent.click(screen.getByRole('button', { name: 'sign in as bo' }));

    await waitFor(() => expect(theme()).toBe('poker'));
    await waitFor(() => expect(style()).toHaveValue('slots'));
  });
});
