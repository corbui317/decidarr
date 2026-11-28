import { describe, it, expect, beforeEach, vi } from 'vitest';
import { clearDatabase } from '../../helpers/mongo';
import { seedConfiguredSettings, seedTestUser } from '../../helpers/auth';
import { connectDB } from '@/lib/db';
import { runMigrations, resetMigrationStateForTests } from '@/lib/migrate';
import { WatchedItem } from '@/lib/models/WatchedItem';
import { SyncChange } from '@/lib/models/SyncChange';
import type { Types } from 'mongoose';

async function seedTautulliItem(overrides: {
  userId: Types.ObjectId;
  plexId: string;
  plexUserId?: number;
  markedManually?: boolean;
}) {
  return WatchedItem.create({
    userId: overrides.userId,
    plexId: overrides.plexId,
    mediaType: 'movie',
    title: 'Some Movie',
    watchedAt: new Date('2026-01-01'),
    source: 'tautulli',
    plexUserId: overrides.plexUserId,
    plexUsername: 'whoever',
    markedManually: overrides.markedManually ?? false,
  });
}

describe('Dropping name-matched Tautulli history (issue #60)', () => {
  beforeEach(async () => {
    await clearDatabase();
    resetMigrationStateForTests();
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  it('keeps a play whose recorded Tautulli user id matches the owner\'s own Plex user id', async () => {
    await connectDB();
    await seedConfiguredSettings();
    const user = await seedTestUser({ plexUserId: '42' });
    const kept = await seedTautulliItem({ userId: user._id as Types.ObjectId, plexId: 'right-1', plexUserId: 42 });

    await runMigrations();

    const stillThere = await WatchedItem.findById(kept._id);
    expect(stillThere?.source).toBe('tautulli');
    expect(stillThere?.plexUserId).toBe(42);
    expect(await SyncChange.countDocuments({ entityId: 'right-1' })).toBe(0);
  });

  it('deletes a play whose recorded Tautulli user id does not match the owner, and emits a sync delete', async () => {
    await connectDB();
    await seedConfiguredSettings();
    const user = await seedTestUser({ plexUserId: '42' });
    const wrongId = await seedTautulliItem({ userId: user._id as Types.ObjectId, plexId: 'wrong-1', plexUserId: 99 });

    await runMigrations();

    expect(await WatchedItem.findById(wrongId._id)).toBeNull();
    const changes = await SyncChange.find({ userId: user._id, entityType: 'watched', entityId: 'wrong-1' });
    expect(changes).toHaveLength(1);
    expect(changes[0].operation).toBe('delete');
  });

  it('deletes a play with no recorded Tautulli user id at all', async () => {
    await connectDB();
    await seedConfiguredSettings();
    const user = await seedTestUser({ plexUserId: '42' });
    const noId = await seedTautulliItem({ userId: user._id as Types.ObjectId, plexId: 'no-id-1' });

    await runMigrations();

    expect(await WatchedItem.findById(noId._id)).toBeNull();
    expect(
      await SyncChange.countDocuments({ userId: user._id, entityType: 'watched', entityId: 'no-id-1', operation: 'delete' })
    ).toBe(1);
  });

  it('keeps an unreliably attributed play the Admin marked watched by hand, as a manual mark', async () => {
    await connectDB();
    await seedConfiguredSettings();
    const user = await seedTestUser({ plexUserId: '42' });
    const manual = await seedTautulliItem({
      userId: user._id as Types.ObjectId,
      plexId: 'manual-1',
      plexUserId: 99,
      markedManually: true,
    });

    await runMigrations();

    const stillThere = await WatchedItem.findById(manual._id);
    expect(stillThere).not.toBeNull();
    expect(stillThere?.source).toBe('manual');
    expect(stillThere?.markedManually).toBe(true);
    expect(stillThere?.plexUserId).toBeUndefined();
    expect(stillThere?.plexUsername).toBeUndefined();
    const changes = await SyncChange.find({ userId: user._id, entityType: 'watched', entityId: 'manual-1' });
    expect(changes).toHaveLength(1);
    expect(changes[0].operation).toBe('upsert');
  });

  it('leaves a play alone while its owner has no real Plex user id yet (legacy-migration placeholder)', async () => {
    await connectDB();
    await seedConfiguredSettings();
    const user = await seedTestUser({ plexUserId: 'migrated-solo' });
    const pending = await seedTautulliItem({ userId: user._id as Types.ObjectId, plexId: 'pending-1', plexUserId: 99 });

    await runMigrations();

    const stillThere = await WatchedItem.findById(pending._id);
    expect(stillThere?.source).toBe('tautulli');
    expect(stillThere?.plexUserId).toBe(99);
    expect(await SyncChange.countDocuments({ entityId: 'pending-1' })).toBe(0);
  });

  it('leaves a play alone while its owner has a bare, non-numeric placeholder id (not migrated-/legacy- prefixed)', async () => {
    await connectDB();
    await seedConfiguredSettings();
    // The legacy migration can look an existing admin up by a bare Plex username when the
    // install's machine id is not known yet; this id carries no digits to verify against.
    const user = await seedTestUser({ plexUserId: 'bareusername' });
    const pending = await seedTautulliItem({ userId: user._id as Types.ObjectId, plexId: 'bare-1', plexUserId: 99 });

    await runMigrations();

    const stillThere = await WatchedItem.findById(pending._id);
    expect(stillThere?.source).toBe('tautulli');
    expect(stillThere?.plexUserId).toBe(99);
    expect(await SyncChange.countDocuments({ entityId: 'bare-1' })).toBe(0);
  });

  it('changes nothing more the second time it runs', async () => {
    await connectDB();
    await seedConfiguredSettings();
    const user = await seedTestUser({ plexUserId: '42' });
    await seedTautulliItem({ userId: user._id as Types.ObjectId, plexId: 'right-1', plexUserId: 42 });
    await seedTautulliItem({ userId: user._id as Types.ObjectId, plexId: 'wrong-1', plexUserId: 99 });
    await seedTautulliItem({ userId: user._id as Types.ObjectId, plexId: 'manual-1', plexUserId: 99, markedManually: true });

    await runMigrations();
    const afterFirst = await WatchedItem.find({ userId: user._id }).sort({ plexId: 1 }).lean();
    const changesAfterFirst = await SyncChange.countDocuments({ userId: user._id, entityType: 'watched' });

    resetMigrationStateForTests();
    await runMigrations();
    const afterSecond = await WatchedItem.find({ userId: user._id }).sort({ plexId: 1 }).lean();
    const changesAfterSecond = await SyncChange.countDocuments({ userId: user._id, entityType: 'watched' });

    expect(afterSecond).toEqual(afterFirst);
    expect(changesAfterSecond).toBe(changesAfterFirst);
  });
});
