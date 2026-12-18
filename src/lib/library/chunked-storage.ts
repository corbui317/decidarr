import { Types, type AnyBulkWriteOperation } from 'mongoose';
import { LibraryCache, type ILibraryItem } from '@/lib/models/LibraryCache';
import { LibraryChunk, type ILibraryChunk } from '@/lib/models/LibraryChunk';
import { LibraryVisibility } from '@/lib/models/LibraryVisibility';
import { createLogger } from '@/lib/logger';
import type { LibraryStorage } from './storage';

const logger = createLogger('LibraryStorage');

/**
 * shortcut: a count, not a byte budget. A chunk stays under MongoDB's 16 MB document limit
 * while its items average under 16 KB each; a typical title takes under 1 KB.
 */
const CHUNK_SIZE = 1000;
/** How often a read retries when concurrent writes keep replacing what it is reading. */
const READ_ATTEMPTS = 5;

type ChunkField = 'items' | 'plexIds';

interface ChunkedHeader {
  generation?: Types.ObjectId;
  chunks?: number;
  expiresAt: Date;
}

/** Stores `values` as the chunks of a new generation, which no header names yet. */
async function writeChunks(field: ChunkField, values: unknown[], expiresAt: Date) {
  const generation = new Types.ObjectId();
  const writes: AnyBulkWriteOperation<ILibraryChunk>[] = [];
  for (let start = 0; start < values.length; start += CHUNK_SIZE) {
    // An update, like the embedded adapter's, casts the values without validating them.
    const filter = { generation, index: writes.length };
    const update = { $set: { expiresAt, [field]: values.slice(start, start + CHUNK_SIZE) } };
    writes.push({ updateOne: { filter, update, upsert: true } });
  }
  if (writes.length > 0) await LibraryChunk.bulkWrite(writes);
  return { generation, chunks: writes.length };
}

async function dropGeneration(generation: Types.ObjectId | undefined): Promise<void> {
  if (generation) await LibraryChunk.deleteMany({ generation });
}

/**
 * The headers `find` returns, each with the values of the generation it names. A write
 * replaces a header's generation in one update and only then deletes the old chunks, so a
 * header whose chunks are incomplete was replaced mid-read and is read again.
 */
async function readChunked<H extends ChunkedHeader>(
  find: () => Promise<H[]>,
  field: ChunkField
): Promise<{ header: H; values: unknown[] }[]> {
  for (let attempt = 0; attempt < READ_ATTEMPTS; attempt++) {
    // A header without a generation predates chunked storage; upgradeLibraryStorage converts it.
    // An expired one reads as absent, so the store resyncs: the TTL monitor may delete its
    // chunks first, and missing chunks then do not mean a concurrent replacement.
    const now = Date.now();
    const headers = (await find()).filter((header) => header.generation && header.expiresAt.getTime() > now);
    const chunks = await LibraryChunk.find({ generation: { $in: headers.map((header) => header.generation) } })
      .sort({ index: 1 })
      .lean<ILibraryChunk[]>();
    const byGeneration = new Map<string, ILibraryChunk[]>();
    for (const chunk of chunks) {
      const key = String(chunk.generation);
      if (!byGeneration.has(key)) byGeneration.set(key, []);
      byGeneration.get(key)!.push(chunk);
    }
    const chunksOf = (header: H) => byGeneration.get(String(header.generation)) ?? [];
    if (headers.every((header) => chunksOf(header).length === header.chunks)) {
      return headers.map((header) => ({ header, values: chunksOf(header).flatMap((chunk): unknown[] => chunk[field] ?? []) }));
    }
  }
  throw new Error('Library storage kept changing while it was read');
}

/**
 * The chunked adapter: each library's shared items, and each user's visible keys, live as
 * chunks of one generation, published by pointing the `librarycaches` or `libraryvisibilities`
 * header at it in one update. Without transactions, readers still never see a half-written
 * library or set, and a replaced, abandoned or expired generation is deleted or expires.
 */
export const chunkedStorage: LibraryStorage = {
  async readLibraries(server, libraryIds) {
    const libraries = await readChunked(
      () => LibraryCache.find({ plexMachineId: server, libraryId: { $in: libraryIds } }).lean(),
      'items'
    );
    return libraries.map(({ header, values }) => ({
      libraryId: header.libraryId,
      libraryName: header.libraryName,
      mediaType: header.mediaType,
      items: values as ILibraryItem[],
      lastSyncedAt: header.lastSyncedAt,
      expiresAt: header.expiresAt,
    }));
  },

  async writeLibrary(server, { items, ...library }) {
    const written = await writeChunks('items', items, library.expiresAt);
    const replaced = await LibraryCache.findOneAndUpdate(
      { plexMachineId: server, libraryId: library.libraryId },
      { $set: { plexMachineId: server, ...library, ...written } },
      { upsert: true, projection: { generation: 1 } }
    ).lean();
    await dropGeneration(replaced?.generation);
  },

  async readVisibility(server, userId, libraryIds) {
    const sets = await readChunked(
      () => LibraryVisibility.find({ userId, plexMachineId: server, libraryId: { $in: libraryIds } }).lean(),
      'plexIds'
    );
    return sets.map(({ header, values }) => ({
      libraryId: header.libraryId,
      plexIds: values as string[],
      lastSyncedAt: header.lastSyncedAt,
      expiresAt: header.expiresAt,
    }));
  },

  async writeVisibility(server, userId, { plexIds, ...visible }) {
    const written = await writeChunks('plexIds', plexIds, visible.expiresAt);
    const key = { userId, plexMachineId: server, libraryId: visible.libraryId };
    const header = { ...key, ...visible, ...written };
    const replaced = await LibraryVisibility.findOneAndUpdate(
      { ...key, lastSyncedAt: { $lt: visible.lastSyncedAt } },
      { $set: header },
      { projection: { generation: 1 } }
    ).lean();
    if (replaced) return dropGeneration(replaced.generation);

    // No older set to replace: store this one only if there is none at all.
    const inserted = await LibraryVisibility.updateOne(key, { $setOnInsert: header }, { upsert: true });
    if (inserted.upsertedCount === 0) await dropGeneration(written.generation);
  },

  async keysVisibleToOthers(server, libraryId, userId) {
    const others = await readChunked(
      () => LibraryVisibility.find({ plexMachineId: server, libraryId, userId: { $ne: userId } }).lean(),
      'plexIds'
    );
    return new Set(others.flatMap(({ values }) => values as string[]));
  },
};

/**
 * Upgrade step: moves each library and visible set stored before chunked storage, with its
 * items or keys embedded in the header, into chunks. Legacy per-user libraries are left for
 * adoptLegacyLibraries.
 */
export async function upgradeLibraryStorage(): Promise<void> {
  const embedded: [typeof LibraryCache.collection, ChunkField, object][] = [
    [LibraryCache.collection, 'items', { plexMachineId: { $exists: true } }],
    [LibraryVisibility.collection, 'plexIds', {}],
  ];
  for (const [collection, field, filter] of embedded) {
    for await (const header of collection.find({ ...filter, [field]: { $exists: true }, generation: { $exists: false } })) {
      try {
        const written = await writeChunks(field, header[field], header.expiresAt);
        const { modifiedCount } = await collection.updateOne(
          { _id: header._id, generation: { $exists: false } },
          { $set: written, $unset: { [field]: '' } }
        );
        if (modifiedCount === 0) await dropGeneration(written.generation);
      } catch (error) {
        // Without it, the next read of that library or set syncs it from Plex again.
        logger.warn('Dropped a cached library entry that could not be converted', {
          libraryId: header.libraryId,
          error: (error as Error).message,
        });
        await collection.deleteOne({ _id: header._id });
      }
    }
  }
}

/**
 * Upgrade step: applies `rewrite` to every stored item, in chunks and in legacy per-user
 * libraries, and saves each document where it changed one. Returns how many it saved.
 */
export async function rewriteStoredItems(rewrite: (item: Record<string, unknown>) => boolean): Promise<number> {
  let rewritten = 0;
  for (const collection of [LibraryChunk.collection, LibraryCache.collection]) {
    for await (const stored of collection.find({ items: { $exists: true } })) {
      const items = stored.items as Record<string, unknown>[];
      if (!items.map((item) => rewrite(item)).includes(true)) continue;
      await collection.updateOne({ _id: stored._id }, { $set: { items } });
      rewritten++;
    }
  }
  return rewritten;
}

/**
 * Upgrade step: re-keys libraries cached before multi-user support (stored per user id) to
 * the server. They become shared metadata only; nobody sees an item until their own sync.
 */
export async function adoptLegacyLibraries(server: string, legacyUserId: Types.ObjectId): Promise<void> {
  const legacyCaches = await LibraryCache.collection.find({ userId: legacyUserId }).toArray();
  if (legacyCaches.length === 0) return;

  for (const cache of legacyCaches) {
    await chunkedStorage.writeLibrary(server, {
      libraryId: cache.libraryId,
      libraryName: cache.libraryName,
      mediaType: cache.mediaType,
      items: cache.items ?? [],
      lastSyncedAt: cache.lastSyncedAt,
      expiresAt: cache.expiresAt,
    });
  }
  await LibraryCache.collection.deleteMany({ userId: legacyUserId });
}

/** Deletes every stored library listing, chunk and visibility record (dev-only E2E dataset switch). */
export async function dropAllChunkedLibraries(): Promise<void> {
  await Promise.all([LibraryCache.deleteMany({}), LibraryChunk.deleteMany({}), LibraryVisibility.deleteMany({})]);
}
