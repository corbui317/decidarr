import type { Types } from 'mongoose';
import type { SyncEntityType } from '@decidarr/api-contracts';
import { SyncChange } from '@/lib/models/SyncChange';
import { SyncEntityRevision } from '@/lib/models/SyncEntityRevision';

// One write per person is numbered and stored at a time, so a higher number is never readable
// before a lower one. In process memory because Decidarr runs as one process (ADR 0001), and on
// globalThis because Next can load this module once per route bundle.
const shared = globalThis as typeof globalThis & { syncFeedTails?: Map<string, Promise<unknown>> };
const tails = (shared.syncFeedTails ??= new Map());

function oneAtATime<T>(key: string, task: () => Promise<T>): Promise<T> {
  const run = (tails.get(key) ?? Promise.resolve()).then(task);
  const tail: Promise<unknown> = run
    .catch(() => {})
    .then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
  tails.set(key, tail);
  return run;
}

/**
 * Records one write in the user's change feed and returns the entity's new revision.
 * Only the user-data store calls this, so every write path emits the same changes.
 */
export async function emitSyncChange(
  userId: Types.ObjectId,
  entityType: SyncEntityType,
  entityId: string,
  operation: 'upsert' | 'delete',
  data: unknown | null
): Promise<number> {
  const deletion = operation === 'delete' ? { $set: { deletedAt: new Date() } } : { $unset: { deletedAt: 1 } };
  const { revision } = (await SyncEntityRevision.findOneAndUpdate(
    { userId, entityType, entityId },
    { $inc: { revision: 1 }, ...deletion },
    { upsert: true, new: true, setDefaultsOnInsert: false }
  ))!;

  await oneAtATime(userId.toString(), async () => {
    const last = await SyncChange.findOne({ userId, seq: { $exists: true } }).sort({ seq: -1 }).lean();
    const seq = (last?.seq ?? 0) + 1;
    await SyncChange.create({
      userId,
      seq,
      // Unused, but the unique index earlier versions built needs a distinct value.
      cursor: `${userId}.${seq}`,
      entityType,
      entityId,
      operation,
      revision,
      changedAt: new Date(),
      data,
    });
  });
  return revision;
}
