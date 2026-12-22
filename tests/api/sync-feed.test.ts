import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { clearDatabase } from '../helpers/mongo';
import { clearTestCookies, seedConfiguredSettings, seedTestUser } from '../helpers/auth';
import { postSyncMutations, syncMutation } from '../helpers/sync';
import { issueTokenPair } from '@/lib/mobile-auth/tokens';
import { clearRateLimitStore } from '@/lib/security/rate-limit';
import { SyncChange } from '@/lib/models/SyncChange';
import { emitSyncChange } from '@/lib/user-data/sync-changes';
import { SYNC_CHANGE_RETENTION_DAYS } from '@decidarr/api-contracts';
import type { IUser } from '@/lib/models/User';
import { GET as changesGet } from '@/app/api/v1/sync/changes/route';
import { GET as bootstrapGet } from '@/app/api/v1/sync/bootstrap/route';
import { WatchedItem } from '@/lib/models/WatchedItem';

describe('sync change feed', () => {
  let user: IUser;
  let token: string;

  beforeEach(async () => {
    await clearDatabase();
    clearTestCookies();
    clearRateLimitStore();
    await seedConfiguredSettings();
    user = await seedTestUser({ plexUserId: 'feed-user', plexUsername: 'feeduser', isAdmin: true });
    token = (await issueTokenPair(user, 'device-1')).accessToken;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const get = (handler: (request: Request) => Promise<Response>, url: string) =>
    handler(new Request(url, { headers: { Authorization: `Bearer ${token}` } }));

  const changes = (cursor?: string, limit = 100) =>
    get(
      changesGet,
      `http://localhost/api/v1/sync/changes?limit=${limit}${cursor === undefined ? '' : `&cursor=${cursor}`}`
    );

  const bootstrap = async () => (await get(bootstrapGet, 'http://localhost/api/v1/sync/bootstrap')).json();

  const mark = (plexId: string) =>
    syncMutation({ entityType: 'watched', entityId: plexId, payload: { title: plexId, mediaType: 'movie' } });

  async function readAll(cursor: string | undefined, limit: number): Promise<string[]> {
    const seen: string[] = [];
    for (;;) {
      const body = await (await changes(cursor, limit)).json();
      seen.push(...body.changes.map((c: { entityId: string }) => c.entityId));
      cursor = body.nextCursor;
      if (!body.hasMore) return seen;
    }
  }

  it('returns every change once when a page ends between changes written at the same moment', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const ids = ['a', 'b', 'c', 'd', 'e'];
    expect((await postSyncMutations(user, ids.map(mark))).status).toBe(200);

    expect(await readAll(undefined, 2)).toEqual(ids);
  });

  it('numbers concurrent writes for one person without gaps or repeats', async () => {
    await Promise.all(
      Array.from({ length: 20 }, (_, i) => emitSyncChange(user._id, 'watched', `${i}`, 'delete', null))
    );

    const seqs = (await SyncChange.find({ userId: user._id }).sort({ seq: 1 }).lean()).map((c) => c.seq);
    expect(seqs).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(await readAll(undefined, 3)).toHaveLength(20);
  });

  it('keeps numbering after a write that failed', async () => {
    vi.spyOn(SyncChange, 'create').mockRejectedValueOnce(new Error('disk full'));
    await expect(emitSyncChange(user._id, 'watched', 'a', 'delete', null)).rejects.toThrow('disk full');

    await emitSyncChange(user._id, 'watched', 'b', 'delete', null);

    expect(await readAll(undefined, 10)).toEqual(['b']);
  });

  it('sends a write made during the first snapshot again rather than missing it', async () => {
    const realFind = WatchedItem.find.bind(WatchedItem);
    vi.spyOn(WatchedItem, 'find').mockImplementationOnce((...args: unknown[]) => {
      // The snapshot's cursor is already taken; this write lands before the data is read.
      const query = realFind(...(args as []));
      const lean = query.lean.bind(query);
      query.sort = () => query;
      query.limit = () => query;
      query.lean = (() => postSyncMutations(user, [mark('late')]).then(() => lean())) as typeof query.lean;
      return query;
    });

    const { cursor } = await bootstrap();

    expect(await readAll(cursor, 10)).toEqual(['late']);
  });

  it('gives a person with no changes a cursor that later changes are read from', async () => {
    const { cursor } = await bootstrap();
    expect(cursor).not.toBe('');

    await postSyncMutations(user, [mark('a')]);

    expect(await readAll(cursor, 10)).toEqual(['a']);
  });

  const expectResync = async (cursor: string) => {
    const res = await changes(cursor);
    expect(res.status).toBe(410);
    expect(await res.json()).toEqual({ error: 'full_resync_required', code: 'FULL_RESYNC_REQUIRED' });
  };

  it('asks for a full resync for a cursor from before changes were numbered', async () => {
    await SyncChange.collection.insertOne({
      userId: user._id,
      cursor: 'legacy',
      entityType: 'watched',
      entityId: 'old',
      operation: 'delete',
      revision: 1,
      changedAt: new Date(),
    });

    await expectResync('legacy');
    // The empty cursor the old server handed out.
    await expectResync('');
    // A legacy change needs no rewrite: it is left out and new ones are served.
    await postSyncMutations(user, [mark('new')]);
    expect(await readAll(undefined, 10)).toEqual(['new']);
  });

  it('asks for a full resync for a cursor it does not know', async () => {
    await expectResync('nonsense');
  });

  it('asks for a full resync for a cursor older than the retention period', async () => {
    const past = new Date(Date.now() - (SYNC_CHANGE_RETENTION_DAYS + 1) * 24 * 60 * 60 * 1000);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(past);
    await emitSyncChange(user._id, 'watched', 'a', 'delete', null);
    const issued = await (await changesGet(
      new Request('http://localhost/api/v1/sync/changes', {
        headers: { Authorization: `Bearer ${(await issueTokenPair(user, 'device-old')).accessToken}` },
      })
    )).json();
    vi.useRealTimers();

    await expectResync(issued.nextCursor);
  });

  it('pages through changes older than the retention period when read from the start', async () => {
    const past = new Date(Date.now() - (SYNC_CHANGE_RETENTION_DAYS + 1) * 24 * 60 * 60 * 1000);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(past);
    for (const id of ['a', 'b', 'c']) await emitSyncChange(user._id, 'watched', id, 'delete', null);
    vi.useRealTimers();

    expect(await readAll(undefined, 1)).toEqual(['a', 'b', 'c']);
  });

  it('keeps serving a person whose latest change is older than the retention period', async () => {
    const past = new Date(Date.now() - (SYNC_CHANGE_RETENTION_DAYS + 1) * 24 * 60 * 60 * 1000);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(past);
    await emitSyncChange(user._id, 'watched', 'a', 'delete', null);
    vi.useRealTimers();

    const { cursor } = await bootstrap();

    expect((await changes(cursor)).status).toBe(200);
  });
});
