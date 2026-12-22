// @vitest-environment jsdom
import { createElement } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '@/auth/AuthProvider';

const server = vi.hoisted(() => ({
  refuseSession: () => {},
  getValidAccessToken: vi.fn(async (): Promise<string | null> => 'token'),
}));
const clearLocalData = vi.hoisted(() => vi.fn());

vi.mock('@react-native-community/netinfo', () => ({ default: { addEventListener: () => () => {} } }));
vi.mock('expo-web-browser', () => ({ openBrowserAsync: vi.fn() }));
vi.mock('@/api/client', () => ({
  getValidAccessToken: server.getValidAccessToken,
  mobileAuthApi: {},
  onReauthRequired: (listener: () => void) => {
    server.refuseSession = listener;
    return () => {};
  },
}));
vi.mock('@/auth/session', () => ({
  getAccessToken: async () => 'token',
  getOrCreateDeviceId: async () => 'device-1',
  getRefreshToken: async () => 'refresh',
  getUserMetadata: async () => ({ id: 'u1', username: 'friend', isAdmin: false }),
  clearSecureSession: vi.fn(),
  storeTokens: vi.fn(),
  storeUserMetadata: vi.fn(),
}));
vi.mock('@/db/database', () => ({ clearLocalData }));

let auth: ReturnType<typeof useAuth>;
function Probe({ onRender }: { onRender: (value: ReturnType<typeof useAuth>) => void }) {
  onRender(useAuth());
  return null;
}

async function signedInApp() {
  render(createElement(AuthProvider, null, createElement(Probe, { onRender: (value) => (auth = value) })));
  await waitFor(() => expect(auth.user).not.toBeNull());
}

// Every tab and the sign-in screen choose what to show by `user`.
describe('when the Session ends', () => {
  afterEach(cleanup);

  it('signs the person out of the screens when any call finds the Session refused, keeping cached data', async () => {
    await signedInApp();

    act(() => server.refuseSession());

    expect(auth).toMatchObject({ state: 'reauth_required', user: null });
    expect(clearLocalData).not.toHaveBeenCalled();
  });

  it('does the same when there is no token left to use', async () => {
    await signedInApp();
    server.getValidAccessToken.mockResolvedValueOnce(null);

    await act(async () => void (await auth.getValidAccessToken()));

    expect(auth).toMatchObject({ state: 'reauth_required', user: null });
  });
});
