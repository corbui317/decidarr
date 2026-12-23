import { vi, describe, it, expect, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SetupWizard from '@/components/SetupWizard';

const { settingsApi, authApi } = vi.hoisted(() => ({
  settingsApi: {
    testTmdb: vi.fn(),
    setup: vi.fn(),
  },
  authApi: {
    startPlexLogin: vi.fn(),
    pollPlexLogin: vi.fn(),
  },
}));

const { setStoredSetupSecret } = vi.hoisted(() => ({ setStoredSetupSecret: vi.fn() }));

vi.mock('@/lib/api', () => ({
  settingsApi,
  authApi,
  formatPlexLoginError: (err: Error) => err.message,
  setStoredSetupSecret,
  LOGIN_ERROR_MESSAGES: { SETUP_SECRET_MISSING: 'Enter the setup key.' },
}));

describe('SetupWizard TMDB validation gate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    settingsApi.testTmdb.mockResolvedValue({ valid: false, error: 'Invalid key' });
    settingsApi.setup.mockResolvedValue({});
  });

  async function goToTmdbStep(user: ReturnType<typeof userEvent.setup>) {
    authApi.startPlexLogin.mockResolvedValue({ authUrl: 'https://plex.tv', state: 'state-1' });
    authApi.pollPlexLogin.mockResolvedValue({
      authorized: true,
      success: true,
      user: { username: 'testuser' },
    });

    render(<SetupWizard onComplete={vi.fn()} setupSecretRequired={false} />);
    await user.click(screen.getByRole('button', { name: /get started/i }));
    await user.click(screen.getByRole('button', { name: /sign in with plex/i }));

    await waitFor(() => {
      expect(screen.getByText(/tmdb integration/i)).toBeInTheDocument();
    }, { timeout: 5000 });
  }

  it('shows Validate instead of Complete when TMDB key fails validation', async () => {
    const user = userEvent.setup();
    await goToTmdbStep(user);

    const input = screen.getByPlaceholderText(/enter your tmdb api key/i);
    await user.type(input, 'bad-key');
    await user.click(screen.getByRole('button', { name: /^validate$/i }));

    await waitFor(() => {
      expect(screen.getByText(/invalid key/i)).toBeInTheDocument();
    });

    expect(screen.getByRole('button', { name: /^validate$/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /complete setup/i })).not.toBeInTheDocument();
  });

  it('stops waiting for Plex when the Admin goes Back', async () => {
    const user = userEvent.setup();
    authApi.startPlexLogin.mockResolvedValue({ authUrl: 'https://plex.tv', state: 'state-1' });
    authApi.pollPlexLogin.mockResolvedValue({ authorized: true, success: true, user: { username: 'testuser' } });

    render(<SetupWizard onComplete={vi.fn()} setupSecretRequired={false} />);
    await user.click(screen.getByRole('button', { name: /get started/i }));
    await user.click(screen.getByRole('button', { name: /sign in with plex/i }));
    await user.click(screen.getByRole('button', { name: /back/i }));
    await new Promise((resolve) => setTimeout(resolve, 2500));

    expect(authApi.pollPlexLogin).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /get started/i })).toBeInTheDocument();
  });
});

describe('SetupWizard setup key', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authApi.startPlexLogin.mockResolvedValue({ authUrl: 'https://plex.tv', state: 'state-1' });
    authApi.pollPlexLogin.mockResolvedValue({ authorized: false });
  });

  it('hides the setup key when the server does not ask for one', async () => {
    const user = userEvent.setup();
    render(<SetupWizard onComplete={vi.fn()} setupSecretRequired={false} />);
    await user.click(screen.getByRole('button', { name: /get started/i }));

    expect(screen.queryByLabelText(/setup key/i)).not.toBeInTheDocument();
  });

  it('says the key is needed, and does not start Plex sign-in, when the box is empty', async () => {
    const user = userEvent.setup();
    render(<SetupWizard onComplete={vi.fn()} setupSecretRequired />);
    await user.click(screen.getByRole('button', { name: /get started/i }));
    await user.click(screen.getByRole('button', { name: /sign in with plex/i }));

    expect(screen.getByText('Enter the setup key.')).toBeInTheDocument();
    expect(authApi.startPlexLogin).not.toHaveBeenCalled();
    expect(setStoredSetupSecret).toHaveBeenLastCalledWith('');
  });

  it('stores the typed key and starts Plex sign-in', async () => {
    const user = userEvent.setup();
    render(<SetupWizard onComplete={vi.fn()} setupSecretRequired />);
    await user.click(screen.getByRole('button', { name: /get started/i }));
    await user.type(screen.getByLabelText(/setup key/i), 'the-setup-key-0123');
    await user.click(screen.getByRole('button', { name: /sign in with plex/i }));

    expect(setStoredSetupSecret).toHaveBeenLastCalledWith('the-setup-key-0123');
    await waitFor(() => expect(authApi.startPlexLogin).toHaveBeenCalled());
  });
});
