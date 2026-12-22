import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import LoginScreen from '@/components/LoginScreen';

const { authApi } = vi.hoisted(() => ({
  authApi: { startPlexLogin: vi.fn(), pollPlexLogin: vi.fn() },
}));

vi.mock('@/lib/api', () => ({
  authApi,
  formatPlexLoginError: (err: Error) => err.message,
}));

const SIGNED_IN = { authorized: true, success: true, user: { id: 'u1', username: 'testuser' }, expiresAt: 1234 };
const WAITING = { authorized: false };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

async function startSignIn() {
  const onLoginSuccess = vi.fn();
  const view = render(<LoginScreen onLoginSuccess={onLoginSuccess} onReconfigure={vi.fn()} />);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /login with plex/i }));
  });
  return { ...view, onLoginSuccess };
}

describe('Plex sign-in flow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    vi.spyOn(window, 'open').mockReturnValue(null);
    authApi.startPlexLogin.mockResolvedValue({ authUrl: 'https://plex.tv', state: 'state-1' });
    authApi.pollPlexLogin.mockResolvedValue(WAITING);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shows no error over a sign-in that worked, on a connection slower than the poll interval', async () => {
    const first = deferred<typeof SIGNED_IN>();
    const second = deferred<typeof SIGNED_IN>();
    second.promise.catch(() => {}); // never asked for once polls wait their turn
    authApi.pollPlexLogin.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { onLoginSuccess } = await startSignIn();

    await advance(4000);
    await act(async () => first.resolve(SIGNED_IN));
    await act(async () => second.reject(new Error('Your sign-in session was lost.')));

    expect(screen.queryByText(/session was lost/i)).not.toBeInTheDocument();
    expect(onLoginSuccess).toHaveBeenCalledExactlyOnceWith(SIGNED_IN.user, 1234);
  });

  it('asks again 2 seconds after each answer and stops after a success', async () => {
    authApi.pollPlexLogin.mockResolvedValueOnce(WAITING).mockResolvedValueOnce(SIGNED_IN);
    await startSignIn();

    await advance(1999);
    expect(authApi.pollPlexLogin).not.toHaveBeenCalled();
    await advance(1);
    await advance(2000);
    await advance(20_000);

    expect(authApi.pollPlexLogin).toHaveBeenCalledTimes(2);
  });

  it('gives up after 10 minutes, even with a poll still unanswered, and ignores its late answer', async () => {
    const late = deferred<typeof SIGNED_IN>();
    authApi.pollPlexLogin.mockReturnValue(late.promise);
    const { onLoginSuccess } = await startSignIn();

    await advance(10 * 60 * 1000);
    expect(screen.getByText('Plex authorization expired, please try again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /login with plex/i })).toBeEnabled();

    await act(async () => late.resolve(SIGNED_IN));
    expect(onLoginSuccess).not.toHaveBeenCalled();
    expect(authApi.pollPlexLogin).toHaveBeenCalledTimes(1);
  });

  it('sends nothing more and reports nothing once the screen is left', async () => {
    const late = deferred<typeof SIGNED_IN>();
    authApi.pollPlexLogin.mockReturnValue(late.promise);
    const { onLoginSuccess, unmount } = await startSignIn();
    await advance(2000);

    unmount();
    await act(async () => late.resolve(SIGNED_IN));
    await advance(20_000);

    expect(onLoginSuccess).not.toHaveBeenCalled();
    expect(authApi.pollPlexLogin).toHaveBeenCalledTimes(1);
  });

  it('opens no Plex window when the screen is left before the start answered', async () => {
    const started = deferred<{ authUrl: string; state: string }>();
    authApi.startPlexLogin.mockReturnValue(started.promise);
    const { unmount } = await startSignIn();

    unmount();
    await act(async () => started.resolve({ authUrl: 'https://plex.tv', state: 'state-1' }));
    await advance(20_000);

    expect(window.open).not.toHaveBeenCalled();
    expect(authApi.pollPlexLogin).not.toHaveBeenCalled();
  });
});
