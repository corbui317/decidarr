// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SyncProvider, useSync } from '@/sync/SyncProvider';

const server = vi.hoisted(() => {
  const later = <T>(value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), 20));
  return {
    bootstrap: vi.fn(() => later({ cursor: '1.1', entities: {} })),
    changes: vi.fn(() => later({ changes: [], nextCursor: '1.2', hasMore: false })),
    mutations: vi.fn(() => later({ results: [], nextCursor: '1.2' })),
  };
});

const auth = vi.hoisted(() => ({
  current: {} as Record<string, unknown>,
}));

const appState = vi.hoisted(() => ({ change: (_next: string) => {} }));
vi.mock('react-native', () => ({
  AppState: {
    addEventListener: (_event: string, listener: (next: string) => void) => {
      appState.change = listener;
      return { remove: () => {} };
    },
  },
}));
vi.mock('@/api/client', () => ({ syncApi: server }));
vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => auth.current }));
vi.mock('@/db/database', () => {
  const state = new Map<string, string>();
  return {
    getSyncState: async (key: string) => state.get(key) ?? null,
    setSyncState: async (key: string, value: string) => void state.set(key, value),
    saveBootstrapData: async () => {},
  };
});
vi.mock('@/sync/queue', () => ({
  getPendingMutations: async () => [],
  getPendingCount: async () => 0,
  getConflictCount: async () => 0,
  removeMutation: async () => {},
  updateMutationStatus: async () => {},
}));

let sync: ReturnType<typeof useSync>;
function Probe({ onRender }: { onRender: (value: ReturnType<typeof useSync>) => void }) {
  onRender(useSync());
  return null;
}

const app = () =>
  createElement(SyncProvider, null, createElement(Probe, { onRender: (value) => (sync = value) }));
// Outside act(), so effects run as they would on a phone rather than batched at the end.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('SyncProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.current = {
      state: 'bootstrapping',
      user: { id: 'u1' },
      isOnline: true,
      getValidAccessToken: async () => 'token',
      endSession: vi.fn(),
    };
  });
  afterEach(cleanup);

  it('stays quiet once the sign-in sync has finished', async () => {
    render(app());
    await wait(400);

    expect(server.bootstrap).toHaveBeenCalledTimes(1);
    expect(server.changes).not.toHaveBeenCalled();
    expect(sync.state).toBe('ready_online');
  });

  it('syncs once when the phone comes back online, and once per "Sync now"', async () => {
    const view = render(app());
    await wait(100);

    auth.current = { ...auth.current, isOnline: false };
    view.rerender(app());
    await wait(100);
    expect(sync.state).toBe('ready_offline');
    expect(server.changes).not.toHaveBeenCalled();

    auth.current = { ...auth.current, isOnline: true };
    view.rerender(app());
    await wait(200);
    expect(server.changes).toHaveBeenCalledTimes(1);

    await sync.syncNow();
    await wait(200);
    expect(server.changes).toHaveBeenCalledTimes(2);
  });

  it('syncs once when the app is opened again', async () => {
    render(app());
    await wait(100);

    appState.change('background');
    appState.change('active');
    await wait(100);

    expect(server.changes).toHaveBeenCalledTimes(1);
  });

  it('ends the session when the server refuses a sync', async () => {
    server.bootstrap.mockImplementationOnce(() => Promise.reject(Object.assign(new Error('no'), { status: 401 })));

    render(app());
    await wait(100);

    expect(auth.current.endSession).toHaveBeenCalled();
  });
});
