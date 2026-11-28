import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { clearDatabase } from '../../helpers/mongo';
import { chunkedStorage } from '@/lib/library/chunked-storage';
import type { StoredLibrary } from '@/lib/library/storage';
import { LibraryCache, type ILibraryItem } from '@/lib/models/LibraryCache';
import { LibraryChunk } from '@/lib/models/LibraryChunk';
import { LibraryVisibility } from '@/lib/models/LibraryVisibility';

const SERVER = 'machine-1';
const USER = '0123456789abcdef01234567';

const items = (count: number, label: string): ILibraryItem[] =>
  Array.from({ length: count }, (_, i) => ({ plexId: `${label}-${i}`, title: `${label} ${i}` }));

function library(contents: ILibraryItem[], expiresAt = new Date(Date.now() + 86_400_000)): StoredLibrary {
  return { libraryId: 'lib-1', libraryName: 'Movies', mediaType: 'movie', items: contents, lastSyncedAt: new Date(), expiresAt };
}

const storedTitles = async () => (await chunkedStorage.readLibraries(SERVER, ['lib-1']))[0]?.items.map((item) => item.title);
const generations = async () => (await LibraryChunk.distinct('generation')).map(String);

describe('Chunked library storage', () => {
  beforeEach(async () => {
    await clearDatabase();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps serving the previous library until a write has stored every chunk', async () => {
    const before = items(1_500, 'old');
    await chunkedStorage.writeLibrary(SERVER, library(before));

    // The next write stalls after storing its chunks, before the header names them.
    const insertMany = LibraryChunk.insertMany.bind(LibraryChunk);
    let release!: () => void;
    let stored!: () => void;
    const stalled = new Promise<void>((resolve) => (release = resolve));
    const reached = new Promise<void>((resolve) => (stored = resolve));
    vi.spyOn(LibraryChunk, 'insertMany').mockImplementationOnce((async (docs: never) => {
      const result = await insertMany(docs);
      stored();
      await stalled;
      return result;
    }) as never);
    const write = chunkedStorage.writeLibrary(SERVER, library(items(2_500, 'new')));
    await reached;

    expect(await storedTitles()).toEqual(before.map((item) => item.title));

    release();
    await write;
    expect(await storedTitles()).toHaveLength(2_500);
  });

  it('reads a library again when a write replaces it between the header and its chunks', async () => {
    await chunkedStorage.writeLibrary(SERVER, library(items(1_500, 'old')));
    const replacement = items(2_500, 'new');

    // Between this read's header and its chunks, another write replaces and deletes them.
    const find = LibraryCache.find.bind(LibraryCache);
    vi.spyOn(LibraryCache, 'find').mockImplementationOnce(((...args: never[]) => {
      const query = find(...args);
      return {
        lean: async () => {
          const headers = await query.lean();
          await chunkedStorage.writeLibrary(SERVER, library(replacement));
          return headers;
        },
      };
    }) as never);

    expect(await storedTitles()).toEqual(replacement.map((item) => item.title));
  });

  it('leaves one whole library and only its chunks after concurrent writes', async () => {
    const writes = ['a', 'b', 'c', 'd'].map((label) => library(items(1_200, label)));
    await Promise.all(writes.map((write) => chunkedStorage.writeLibrary(SERVER, write)));

    const titles = await storedTitles();
    expect(writes.map((write) => write.items.map((item) => item.title))).toContainEqual(titles);
    const header = await LibraryCache.findOne({ plexMachineId: SERVER, libraryId: 'lib-1' }).lean();
    expect(await generations()).toEqual([String(header!.generation)]);
  });

  it('keeps the newest visible set and only its chunks when an older listing is written after it', async () => {
    const expiresAt = new Date(Date.now() + 86_400_000);
    const newer = { libraryId: 'lib-1', plexIds: ['1', '2'], lastSyncedAt: new Date(2_000), expiresAt };
    const older = { libraryId: 'lib-1', plexIds: ['1', '2', '3'], lastSyncedAt: new Date(1_000), expiresAt };

    await chunkedStorage.writeVisibility(SERVER, USER, newer);
    await chunkedStorage.writeVisibility(SERVER, USER, older);

    expect(await chunkedStorage.readVisibility(SERVER, USER, ['lib-1'])).toEqual([newer]);
    const header = await LibraryVisibility.findOne({ userId: USER }).lean();
    expect(await generations()).toEqual([String(header!.generation)]);
  });

  it('expires every chunk with the header that names it, so no write leaves data that never expires', async () => {
    const expiresAt = new Date(Date.now() + 3_600_000);
    await chunkedStorage.writeLibrary(SERVER, library(items(2_500, 'item'), expiresAt));

    const chunks = await LibraryChunk.find({}).lean();
    expect(chunks).toHaveLength(3);
    expect(chunks.every((chunk) => chunk.expiresAt.getTime() === expiresAt.getTime())).toBe(true);
    const indexes = await LibraryChunk.collection.indexes();
    expect(indexes).toContainEqual(expect.objectContaining({ key: { expiresAt: 1 }, expireAfterSeconds: 0 }));
  });
});
