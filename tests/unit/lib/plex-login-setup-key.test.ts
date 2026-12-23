import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const SETUP_HEADER = 'X-Decidarr-Setup-Secret';

function memorySessionStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: (key, value) => void items.set(key, String(value)),
  };
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

function sentHeaders(fetchMock: ReturnType<typeof vi.fn>, call: number): Headers {
  const init = fetchMock.mock.calls[call][1] as RequestInit | undefined;
  return new Headers(init?.headers);
}

describe('Plex sign-in sends the setup key (first-run setup)', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('sessionStorage', memorySessionStorage());
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the stored key on both the start and every poll, since the server checks both', async () => {
    const { authApi, setStoredSetupSecret } = await import('@/lib/api');
    fetchMock
      .mockResolvedValueOnce(json({ authUrl: 'https://app.plex.tv/auth', state: 'state-1' }))
      .mockResolvedValueOnce(json({ authorized: false }));

    setStoredSetupSecret('  the-setup-key-0123  ');
    await authApi.startPlexLogin();
    await authApi.pollPlexLogin('state-1');

    expect(sentHeaders(fetchMock, 0).get(SETUP_HEADER)).toBe('the-setup-key-0123');
    expect(sentHeaders(fetchMock, 1).get(SETUP_HEADER)).toBe('the-setup-key-0123');
  });

  it('stops sending an earlier key once an empty one is stored', async () => {
    const { authApi, setStoredSetupSecret, getStoredSetupSecret } = await import('@/lib/api');
    fetchMock.mockResolvedValue(json({ authorized: false }));

    setStoredSetupSecret('an-earlier-wrong-key');
    setStoredSetupSecret('   ');
    await authApi.pollPlexLogin('state-1');

    expect(getStoredSetupSecret()).toBeNull();
    expect(sentHeaders(fetchMock, 0).has(SETUP_HEADER)).toBe(false);
  });
});
