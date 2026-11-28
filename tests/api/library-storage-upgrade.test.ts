import { describe, it, expect, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';
import { clearDatabase } from '../helpers/mongo';
import {
  seedConfiguredSettings,
  seedTestUser,
  authenticateTestSession,
  clearTestCookies,
} from '../helpers/auth';
import { fakeIntegrations, plexLibraryItems, plexSections, TEST_PLEX_SERVER } from '../helpers/fake-integrations';
import { resetMigrationStateForTests, runMigrations } from '@/lib/migrate';
import type { ILibraryItem } from '@/lib/models/LibraryCache';
import type { IUser } from '@/lib/models/User';

import { GET as itemsGet } from '@/app/api/library/[id]/items/route';

const FRIEND_SERVER_TOKEN = 'friend-server-token-abcdefghijk';
const NEWCOMER_SERVER_TOKEN = 'newcomer-server-token-abcdefghi';

/** More titles than one chunk holds, half of them R-rated. */
const STORED: ILibraryItem[] = Array.from({ length: 2_500 }, (_, i) => ({
  plexId: String(i + 1),
  title: `Movie ${i + 1}`,
  year: 2000 + (i % 20),
  contentRating: i % 2 ? 'R' : 'PG',
}));
const ALL_KEYS = STORED.map((item) => item.plexId);
/** The Admin shares no R-rated title with the Friend. */
const FRIEND_KEYS = STORED.filter((item) => item.contentRating === 'PG').map((item) => item.plexId);
/** A user with no visible set yet, who Plex shows ten titles. */
const NEWCOMER_VIEW = STORED.slice(0, 10);

async function loadItems() {
  const res = await itemsGet(new NextRequest('http://localhost/api/library/lib-1/items') as never, {
    params: Promise.resolve({ id: 'lib-1' }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as { items: ILibraryItem[]; fromCache: boolean };
}

const keysOf = ({ items }: { items: ILibraryItem[] }) => items.map((item) => item.plexId).sort();

describe('Libraries and visible sets cached before chunked storage', () => {
  let admin: IUser;
  let friend: IUser;
  let newcomer: IUser;
  let listings: string[];

  beforeEach(async () => {
    await clearDatabase();
    clearTestCookies();
    await seedConfiguredSettings();
    admin = await seedTestUser({ plexUserId: 'admin-1', plexUsername: 'admin', isAdmin: true });
    friend = await seedTestUser({
      plexUserId: 'friend-1',
      plexUsername: 'friend',
      isAdmin: false,
      serverToken: FRIEND_SERVER_TOKEN,
    });
    newcomer = await seedTestUser({
      plexUserId: 'newcomer-1',
      plexUsername: 'newcomer',
      isAdmin: false,
      serverToken: NEWCOMER_SERVER_TOKEN,
    });

    // Stored the way the embedded adapter wrote them: items and keys inside one document each.
    const db = mongoose.connection.db!;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 86_400_000);
    const place = { plexMachineId: 'machine-1', libraryId: 'lib-1' };
    await db.collection('librarycaches').insertOne({
      ...place,
      libraryName: 'Movies',
      mediaType: 'movie',
      items: STORED,
      lastSyncedAt: now,
      expiresAt,
    });
    await db.collection('libraryvisibilities').insertMany([
      { ...place, userId: admin._id, plexIds: ALL_KEYS, lastSyncedAt: now, expiresAt },
      { ...place, userId: friend._id, plexIds: FRIEND_KEYS, lastSyncedAt: now, expiresAt },
    ]);

    // The upgraded server starts and migrates.
    resetMigrationStateForTests();
    await runMigrations();

    listings = [];
    const views: Record<string, ILibraryItem[]> = { [NEWCOMER_SERVER_TOKEN]: NEWCOMER_VIEW };
    fakeIntegrations(({ url, headers }) => {
      const token = headers.get('X-Plex-Token') ?? '';
      if (url.origin !== TEST_PLEX_SERVER) return new Response('unauthorized', { status: 401 });
      if (url.pathname === '/library/sections') return plexSections([{ id: 'lib-1', title: 'Movies', type: 'movie' }]);
      if (url.pathname === '/library/sections/lib-1/all') {
        listings.push(token);
        return views[token] ? plexLibraryItems(views[token]) : new Response('unavailable', { status: 503 });
      }
      return new Response('not found', { status: 404 });
    });
  });

  it('converts what the embedded adapter accepted, and drops for a resync what it cannot convert', async () => {
    const db = mongoose.connection.db!;
    const expiresAt = new Date(Date.now() + 86_400_000);
    const stored = { plexMachineId: 'machine-1', libraryName: 'Shows', mediaType: 'show', lastSyncedAt: new Date(), expiresAt };
    await db.collection('librarycaches').insertMany([
      { ...stored, libraryId: 'untitled', items: [{ plexId: '1', title: '' }] },
      { ...stored, libraryId: 'unreadable', items: [{ plexId: '1', title: 'Show', year: 'unknown' }] },
    ]);

    resetMigrationStateForTests();
    await runMigrations();

    const headers = await db.collection('librarycaches').find({ libraryId: { $in: ['untitled', 'unreadable'] } }).toArray();
    expect(headers.map((header) => [header.libraryId, header.chunks])).toEqual([['untitled', 1]]);
    await authenticateTestSession({ user: admin });
    expect((await loadItems()).fromCache).toBe(true);
  });

  it('keeps no item or key embedded in a header', async () => {
    const db = mongoose.connection.db!;
    expect(await db.collection('librarycaches').countDocuments({ items: { $exists: true } })).toBe(0);
    expect(await db.collection('libraryvisibilities').countDocuments({ plexIds: { $exists: true } })).toBe(0);
  });

  it("serves each user their own cached view without asking Plex again", async () => {
    await authenticateTestSession({ user: admin });
    const adminView = await loadItems();
    expect(adminView.fromCache).toBe(true);
    expect(keysOf(adminView)).toEqual([...ALL_KEYS].sort());

    await authenticateTestSession({ user: friend });
    const friendView = await loadItems();
    expect(friendView.fromCache).toBe(true);
    expect(keysOf(friendView)).toEqual([...FRIEND_KEYS].sort());

    expect(listings).toEqual([]);
  });

  it("gives a user with no visible set only what Plex shows them, never another user's view", async () => {
    await authenticateTestSession({ user: newcomer });
    const view = await loadItems();
    expect(view.fromCache).toBe(false);
    expect(keysOf(view)).toEqual(NEWCOMER_VIEW.map((item) => item.plexId).sort());
    expect(listings).toEqual([NEWCOMER_SERVER_TOKEN]);

    // The Admin's and Friend's views stay as they were.
    await authenticateTestSession({ user: friend });
    expect(keysOf(await loadItems())).toEqual([...FRIEND_KEYS].sort());
    await authenticateTestSession({ user: admin });
    expect(keysOf(await loadItems())).toEqual([...ALL_KEYS].sort());
  });
});
