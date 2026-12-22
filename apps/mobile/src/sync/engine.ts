import {
  MAX_MUTATION_BATCH_SIZE,
  type SyncBootstrapResponse,
  type SyncChangesResponse,
  type SyncClientState,
  type SyncMutation,
  type SyncMutationBatchResponse,
} from '@decidarr/api-contracts';
import { requiresSignIn } from './state';

export interface SyncDeps {
  api: {
    bootstrap: () => Promise<SyncBootstrapResponse>;
    changes: (cursor: string) => Promise<SyncChangesResponse>;
    mutations: (mutations: SyncMutation[]) => Promise<SyncMutationBatchResponse>;
  };
  storage: {
    getSyncState: (key: string) => Promise<string | null>;
    setSyncState: (key: string, value: string) => Promise<void>;
    saveBootstrapData: (data: SyncBootstrapResponse['entities']) => Promise<void>;
    getPendingMutations: () => Promise<SyncMutation[]>;
    getPendingCount: () => Promise<number>;
    getConflictCount: () => Promise<number>;
    removeMutation: (mutationId: string) => Promise<void>;
    updateMutationStatus: (mutationId: string, status: 'failed' | 'conflict') => Promise<void>;
  };
  now: () => Date;
  /** Null when there is no usable token right now; the auth layer decides what that means. */
  getAccessToken: () => Promise<string | null>;
  /** The server refused the session: only a new sign-in helps. */
  onSignInRequired: () => void;
}

export interface SyncSnapshot {
  state: SyncClientState;
  lastSyncAt: string | null;
  pendingCount: number;
}

/**
 * Every sync rule of the app. A sync runs only for an event (signed in, online again,
 * app reopened, after a Spin, "Sync now"), one at a time, and finishing one never starts another.
 */
export function createSyncEngine({ api, storage, now, getAccessToken, onSignInRequired }: SyncDeps) {
  let signedIn = false;
  let online = true;
  let signInRequired = false;
  let phase: 'bootstrapping' | 'syncing' | null = null;
  let reloadNeeded = false;
  let lastSyncAt: string | null = null;
  let pendingCount = 0;
  let conflictCount = 0;
  let running: Promise<void> | null = null;
  let runAgain = false;
  /** Changes at every sign-in and sign-out, so a sync still in flight writes nothing afterwards. */
  let session = 0;

  const listeners = new Set<() => void>();
  let snapshot = take();

  function take(): SyncSnapshot {
    const idle = online ? 'ready_online' : 'ready_offline';
    // "Sign in again" and "needs attention" outlast any sync.
    const state = signInRequired ? 'reauth_required' : conflictCount > 0 ? 'conflict' : (phase ?? idle);
    return { state, lastSyncAt, pendingCount };
  }

  function publish() {
    snapshot = take();
    listeners.forEach((listener) => listener());
  }

  async function readStored() {
    const started = session;
    const [stored, pending, conflicts] = await Promise.all([
      storage.getSyncState('lastSyncAt'),
      storage.getPendingCount(),
      storage.getConflictCount(),
    ]);
    if (started !== session) return;
    lastSyncAt = stored;
    pendingCount = pending;
    conflictCount = conflicts;
    publish();
  }

  async function send(current: () => boolean) {
    const pending = await storage.getPendingMutations();
    for (let i = 0; i < pending.length && current(); i += MAX_MUTATION_BATCH_SIZE) {
      const batch = pending.slice(i, i + MAX_MUTATION_BATCH_SIZE);
      let results: SyncMutationBatchResponse['results'];
      try {
        ({ results } = await api.mutations(batch));
      } catch (err) {
        for (const { mutationId } of batch) await storage.updateMutationStatus(mutationId, 'failed');
        throw err;
      }
      for (const item of results) {
        if (item.status === 'applied' || item.status === 'duplicate') {
          await storage.removeMutation(item.mutationId);
        } else {
          // A conflict, or a rejection by the same rules the web app follows: retrying cannot help.
          await storage.updateMutationStatus(item.mutationId, 'conflict');
        }
      }
    }
  }

  async function receive(reload: boolean, current: () => boolean) {
    const cursor = await storage.getSyncState('cursor');
    if (!reload && cursor !== null) {
      try {
        const { changes, nextCursor } = await api.changes(cursor);
        if (changes.length === 0) {
          if (current()) await storage.setSyncState('cursor', nextCursor);
          return;
        }
      } catch (err) {
        // 410: the feed cannot serve this cursor any more. Waiting changes stay queued.
        if ((err as { status?: number }).status !== 410) throw err;
      }
    }
    const data = await api.bootstrap();
    if (!current()) return;
    await storage.saveBootstrapData(data.entities);
    // The cursor the snapshot came with: anything written after it is still to be read.
    await storage.setSyncState('cursor', data.cursor);
  }

  async function syncOnce() {
    const started = session;
    const current = () => started === session;
    const token = await getAccessToken();
    if (!token || !current()) return;

    const reload = reloadNeeded;
    reloadNeeded = false;
    phase = reload ? 'bootstrapping' : 'syncing';
    publish();
    try {
      await send(current);
      await receive(reload, current);
      if (!current()) return;
      const finished = now().toISOString();
      await storage.setSyncState('lastSyncAt', finished);
      lastSyncAt = finished;
    } catch (err) {
      if (!current()) return;
      // A failed sync leaves the cache and the last sync time as they were.
      reloadNeeded ||= reload;
      if (requiresSignIn(err)) {
        signInRequired = true;
        onSignInRequired();
      }
    } finally {
      phase = null;
      await readStored();
    }
  }

  function request(): Promise<void> {
    if (!signedIn || !online || signInRequired) return Promise.resolve();
    if (running) {
      runAgain = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          runAgain = false;
          await syncOnce();
        } while (runAgain && signedIn && online && !signInRequired);
      } finally {
        running = null;
      }
    })();
    return running;
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    signedIn() {
      session += 1;
      signedIn = true;
      signInRequired = false;
      reloadNeeded = true;
      void readStored();
      return request();
    },
    signedOut() {
      session += 1;
      signedIn = false;
      signInRequired = false;
      lastSyncAt = null;
      pendingCount = 0;
      conflictCount = 0;
      publish();
    },
    setOnline(value: boolean) {
      if (value === online) return Promise.resolve();
      online = value;
      publish();
      return value ? request() : Promise.resolve();
    },
    syncNow: request,
  };
}
