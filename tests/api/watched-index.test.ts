import { describe, it, expect, beforeEach } from 'vitest';
import { clearDatabase } from '../helpers/mongo';
import { connectDB } from '@/lib/db';
import { resetMigrationStateForTests, runMigrations } from '@/lib/migrate';
import { WatchedItem } from '@/lib/models/WatchedItem';

const indexNames = async () => (await WatchedItem.collection.indexes()).map((index) => index.name);

describe('the watched items index on user alone', () => {
  beforeEach(async () => {
    await clearDatabase();
    await connectDB();
    resetMigrationStateForTests();
  });

  it('is dropped from an existing install, keeping the data, and dropping it again is harmless', async () => {
    await WatchedItem.collection.createIndex({ userId: 1 });
    await WatchedItem.create({ userId: '000000000000000000000002', plexId: '1', mediaType: 'movie', title: 'Kept' });

    await runMigrations();
    expect(await indexNames()).not.toContain('userId_1');

    resetMigrationStateForTests();
    await runMigrations();
    expect(await WatchedItem.countDocuments()).toBe(1);
  });
});
