import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SyncMutation } from '@decidarr/api-contracts';
import { createSyncEngine } from '@/sync/engine';

const NOW = new Date('2026-12-22T12:00:00.000Z');
const EARLIER = '2026-12-01T00:00:00.000Z';

function fail(status: number): never {
  throw Object.assign(new Error(`HTTP ${status}`), { status });
}

/** A fake server, storage and clock around a real engine. */
function setup() {
  const stored = new Map<string, string>();
  const queue = new Map<string, string>();
  const saved: unknown[] = [];
  const api = {
    bootstrap: vi.fn(async () => ({ cursor: 'snapshot', entities: { n: saved.length } }) as never),
    changes: vi.fn(async (_cursor: string) => ({ changes: [] as unknown[], nextCursor: 'next' }) as never),
    mutations: vi.fn(async (sent: SyncMutation[]) => ({
      results: sent.map(({ mutationId }) => ({ mutationId, status: 'applied' })),
      nextCursor: 'far-ahead',
    }) as never),
  };
  const onSignInRequired = vi.fn();
  const engine = createSyncEngine({
    api,
    storage: {
      getSyncState: async (key) => stored.get(key) ?? null,
      setSyncState: async (key, value) => void stored.set(key, value),
      saveBootstrapData: async (data) => void saved.push(data),
      getPendingMutations: async () =>
        [...queue].filter(([, status]) => status !== 'conflict').map(([mutationId]) => ({ mutationId }) as SyncMutation),
      getPendingCount: async () => queue.size,
      getConflictCount: async () => [...queue.values()].filter((status) => status === 'conflict').length,
      removeMutation: async (id) => void queue.delete(id),
      updateMutationStatus: async (id, status) => void queue.set(id, status),
    },
    now: () => NOW,
    getAccessToken: async () => 'token',
    onSignInRequired,
  });
  /** Signed in, with the first snapshot loaded and the server calls forgotten. */
  const start = async () => {
    await engine.signedIn();
    vi.clearAllMocks();
    saved.length = 0;
  };
  return { engine, api, stored, queue, saved, onSignInRequired, start };
}

describe('sync engine', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    t = setup();
  });

  it('loads a snapshot at sign-in and keeps the cursor that came with it', async () => {
    await t.engine.signedIn();

    expect(t.api.bootstrap).toHaveBeenCalledTimes(1);
    expect(t.api.changes).not.toHaveBeenCalled();
    expect(t.stored.get('cursor')).toBe('snapshot');
    expect(t.engine.getSnapshot()).toMatchObject({ state: 'ready_online', lastSyncAt: NOW.toISOString() });
  });

  it('runs one more sync, never an overlapping one, for events that arrive during a sync', async () => {
    await t.start();
    let open = 0;
    let most = 0;
    t.api.changes.mockImplementation(async () => {
      most = Math.max(most, ++open);
      await new Promise((resolve) => setTimeout(resolve, 20));
      open--;
      return { changes: [], nextCursor: 'next' } as never;
    });

    await Promise.all([t.engine.syncNow(), t.engine.syncNow(), t.engine.syncNow()]);

    expect(t.api.changes).toHaveBeenCalledTimes(2);
    expect(most).toBe(1);
  });

  it('does not sync while offline, and syncs once when back online', async () => {
    await t.start();

    await t.engine.setOnline(false);
    await t.engine.syncNow();
    expect(t.api.changes).not.toHaveBeenCalled();

    await t.engine.setOnline(true);
    expect(t.api.changes).toHaveBeenCalledTimes(1);
  });

  it('sends its own changes and then reads the feed from where it was', async () => {
    await t.start();
    t.queue.set('m1', 'pending');

    await t.engine.syncNow();

    expect(t.api.changes).toHaveBeenCalledWith('snapshot');
    expect(t.api.mutations.mock.invocationCallOrder[0]).toBeLessThan(t.api.changes.mock.invocationCallOrder[0]);
    expect(t.stored.get('cursor')).toBe('next');
    expect(t.queue.size).toBe(0);
  });

  it('keeps the cursor of a reload instead of going back to the one of the feed page', async () => {
    await t.start();
    t.api.changes.mockResolvedValue({ changes: [{}], nextCursor: 'older' } as never);

    await t.engine.syncNow();

    expect(t.saved).toHaveLength(1);
    expect(t.stored.get('cursor')).toBe('snapshot');
  });

  it('reloads the snapshot on "full resync required" and keeps waiting changes', async () => {
    await t.start();
    t.queue.set('m1', 'conflict');
    t.api.changes.mockImplementation(async () => fail(410));

    await t.engine.syncNow();

    expect(t.saved).toHaveLength(1);
    expect(t.queue.get('m1')).toBe('conflict');
  });

  it('keeps "needs attention" through later syncs', async () => {
    await t.start();
    t.queue.set('m1', 'pending');
    t.api.mutations.mockResolvedValueOnce({ results: [{ mutationId: 'm1', status: 'conflict' }] } as never);

    await t.engine.syncNow();
    await t.engine.syncNow();

    expect(t.engine.getSnapshot()).toMatchObject({ state: 'conflict', pendingCount: 1 });
  });

  it('keeps "sign in again" until the next sign-in', async () => {
    await t.start();
    t.api.changes.mockImplementation(async () => fail(401));

    await t.engine.syncNow();
    await t.engine.syncNow();
    await t.engine.setOnline(false);
    await t.engine.setOnline(true);

    expect(t.api.changes).toHaveBeenCalledTimes(1);
    expect(t.onSignInRequired).toHaveBeenCalledTimes(1);
    expect(t.engine.getSnapshot().state).toBe('reauth_required');
  });

  it('leaves the cache and the last sync time alone when a sync fails', async () => {
    t.stored.set('lastSyncAt', EARLIER);
    t.api.bootstrap.mockImplementation(async () => fail(500));

    await t.engine.signedIn();

    expect(t.saved).toEqual([]);
    expect(t.stored.get('lastSyncAt')).toBe(EARLIER);
    expect(t.engine.getSnapshot()).toMatchObject({ state: 'ready_online', lastSyncAt: EARLIER });
  });

  it('retries the snapshot it still owes on the next event', async () => {
    t.api.bootstrap.mockImplementationOnce(async () => fail(500));
    t.stored.set('cursor', 'old');
    await t.engine.signedIn();

    await t.engine.syncNow();

    expect(t.saved).toHaveLength(1);
  });

  it('writes nothing for a sync that finishes after sign-out', async () => {
    let release = () => {};
    t.api.bootstrap.mockImplementation(
      () => new Promise((resolve) => (release = () => resolve({ cursor: 'late', entities: {} } as never)))
    );
    const running = t.engine.signedIn();
    await vi.waitFor(() => expect(t.api.bootstrap).toHaveBeenCalled());

    t.engine.signedOut();
    release();
    await running;

    expect(t.saved).toEqual([]);
    expect(t.stored.has('cursor')).toBe(false);
  });
});
