import crypto from 'crypto';
import { Types } from 'mongoose';
import type {
  MutationResult,
  SyncBootstrapResponse,
  SyncChange,
  SyncMutation,
  SyncMutationBatchResponse,
} from '@decidarr/api-contracts';
import { SYNC_CHANGE_RETENTION_DAYS, SYNC_SCHEMA_VERSION } from '@decidarr/api-contracts';
import { SyncChange as SyncChangeModel } from '@/lib/models/SyncChange';
import { SyncEntityRevision } from '@/lib/models/SyncEntityRevision';
import { AppliedSyncMutation } from '@/lib/models/AppliedSyncMutation';
import { WatchedItem } from '@/lib/models/WatchedItem';
import { SpinHistoryEntry } from '@/lib/models/SpinHistoryEntry';
import { IUser, User } from '@/lib/models/User';
import { DomainError } from '@/lib/request/errors';
import {
  deleteSpin,
  markWatched,
  recordSpin,
  toPreferenceContract,
  toSpinHistoryContract,
  toWatchedContract,
  unmarkWatched,
  updatePreferences,
  type UserDataActor,
} from '@/lib/user-data';
import { createLogger } from '@/lib/logger';

const logger = createLogger('Sync');

/**
 * A feed cursor: the last number the client has, and when it was told so. Every change after it
 * is newer than that moment, so a cursor younger than the retention period has lost nothing.
 */
function cursorAt(seq: number, issuedAt: Date = new Date()): string {
  return `${seq}.${issuedAt.getTime()}`;
}

async function latestCursor(userId: Types.ObjectId): Promise<string> {
  const latest = await SyncChangeModel.findOne({ userId, seq: { $exists: true } })
    .sort({ seq: -1 })
    .lean();
  return cursorAt(latest?.seq ?? 0);
}

/** The number to read after; refuses a cursor this feed did not issue or can no longer serve. */
async function readCursor(userId: Types.ObjectId, cursor: string): Promise<{ after: number; issuedAt: Date }> {
  const match = /^(\d+)\.(\d+)$/.exec(cursor);
  const retentionCutoff = Date.now() - SYNC_CHANGE_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  if (match && Number(match[2]) >= retentionCutoff) {
    const seq = Number(match[1]);
    if (seq === 0 || (await SyncChangeModel.exists({ userId, seq }))) {
      return { after: seq, issuedAt: new Date(Number(match[2])) };
    }
  }
  throw new DomainError('FULL_RESYNC_REQUIRED');
}

export async function buildBootstrap(userId: Types.ObjectId): Promise<SyncBootstrapResponse> {
  // Taken before the data is read: a write during the snapshot is sent again rather than missed.
  const cursor = await latestCursor(userId);
  const [user, watched, spinHistory] = await Promise.all([
    User.findById(userId),
    WatchedItem.find({ userId }).sort({ watchedAt: -1 }).limit(500).lean(),
    SpinHistoryEntry.find({ userId }).sort({ spunAt: -1 }).limit(500).lean(),
  ]);
  if (!user) {
    throw new DomainError('UNAUTHENTICATED');
  }

  return {
    schemaVersion: SYNC_SCHEMA_VERSION,
    cursor,
    serverTime: new Date().toISOString(),
    entities: {
      preferences: toPreferenceContract(user),
      watched: watched.map(toWatchedContract),
      spinHistory: spinHistory.map(toSpinHistoryContract),
    },
  };
}

export async function getChanges(
  userId: Types.ObjectId,
  cursor: string | null,
  limit: number
): Promise<{ changes: SyncChange[]; nextCursor: string; hasMore: boolean }> {
  const { after, issuedAt } =
    cursor === null ? { after: 0, issuedAt: new Date() } : await readCursor(userId, cursor);

  const docs = await SyncChangeModel.find({ userId, seq: { $gt: after } })
    .sort({ seq: 1 })
    .limit(limit + 1)
    .lean();

  const hasMore = docs.length > limit;
  const page = hasMore ? docs.slice(0, limit) : docs;

  // The store wrote each change's data from the entity's contract; the reply check enforces it.
  const changes = page.map(
    (doc) =>
      ({
        cursor: cursorAt(doc.seq!, doc.changedAt),
        entityType: doc.entityType,
        entityId: doc.entityId,
        operation: doc.operation,
        revision: doc.revision,
        changedAt: doc.changedAt.toISOString(),
        data: doc.data ?? null,
      }) as SyncChange
  );

  const last = page[page.length - 1];
  // Part way through, what is left is newer than both the last change sent and the cursor read.
  const nextCursor = cursorAt(
    last?.seq ?? after,
    hasMore ? new Date(Math.max(last.changedAt.getTime(), issuedAt.getTime())) : undefined
  );

  return { changes, nextCursor, hasMore };
}

function hashMutationResult(result: MutationResult): string {
  return crypto.createHash('sha256').update(JSON.stringify(result)).digest('hex');
}

/** When the client made the change, never later than now. */
function clientTime(clientChangedAt: string): Date {
  return new Date(Math.min(Date.parse(clientChangedAt), Date.now()));
}

/** Hands one mutation to the user-data store, which validates and applies it exactly as the REST route would. */
async function applySingleMutation(
  actor: UserDataActor,
  mutation: SyncMutation
): Promise<{ revision: number; entityId?: string }> {
  switch (`${mutation.entityType}:${mutation.operation}`) {
    case 'preference:upsert':
      if (mutation.entityId !== actor.userId.toString()) {
        throw new DomainError('VALIDATION_FAILED', 'A preference mutation must name your own user id');
      }
      return updatePreferences(actor, mutation.payload);
    case 'watched:upsert':
      return markWatched(actor, mutation.entityId, mutation.payload, clientTime(mutation.clientChangedAt));
    case 'watched:delete':
      return unmarkWatched(actor, mutation.entityId);
    case 'spin_history:upsert': {
      const { entry, revision } = await recordSpin(actor, mutation.payload, clientTime(mutation.clientChangedAt));
      return { revision, entityId: entry?._id.toString() };
    }
    case 'spin_history:delete':
      return deleteSpin(actor, mutation.entityId);
    default:
      throw new DomainError('VALIDATION_FAILED', `Unsupported mutation: ${mutation.operation} ${mutation.entityType}`);
  }
}

/**
 * Applies a batch of mutations in order. This only keeps the sync bookkeeping:
 * a mutation id already seen is a duplicate, and a base revision that is no longer
 * current is a conflict. Every write, and every refusal, comes from the user-data store.
 */
export async function applyMutations(
  user: IUser,
  mutations: SyncMutation[]
): Promise<SyncMutationBatchResponse> {
  const userId = user._id as Types.ObjectId;
  const actor: UserDataActor = { userId, isAdmin: user.isAdmin };
  const results: MutationResult[] = [];

  const record = async (mutation: SyncMutation, result: MutationResult, revision: number | null) => {
    await AppliedSyncMutation.create({
      userId,
      mutationId: mutation.mutationId,
      deviceId: mutation.deviceId,
      entityType: mutation.entityType,
      entityId: mutation.entityId,
      status: result.status,
      revision,
      conflictReason: result.status === 'conflict' ? result.reason : result.status === 'rejected' ? result.code : undefined,
      resultHash: hashMutationResult(result),
    });
    results.push(result);
  };

  for (const mutation of mutations) {
    const existing = await AppliedSyncMutation.findOne({ userId, mutationId: mutation.mutationId }).lean();
    if (existing) {
      results.push({ mutationId: mutation.mutationId, status: 'duplicate', revision: existing.revision ?? 0 });
      continue;
    }

    const entityRevision = await SyncEntityRevision.findOne({
      userId,
      entityType: mutation.entityType,
      entityId: mutation.entityId,
    }).lean();

    if (mutation.baseRevision !== null && entityRevision && entityRevision.revision !== mutation.baseRevision) {
      await record(
        mutation,
        {
          mutationId: mutation.mutationId,
          status: 'conflict',
          reason: entityRevision.deletedAt ? 'deleted' : 'revision_mismatch',
          serverRevision: entityRevision.revision,
          serverValue: null,
        },
        entityRevision.revision
      );
      continue;
    }

    try {
      const { revision, entityId } = await applySingleMutation(actor, mutation);
      await record(
        mutation,
        { mutationId: mutation.mutationId, status: 'applied', revision, ...(entityId ? { entityId } : {}) },
        revision
      );
    } catch (err) {
      if (!(err instanceof DomainError)) throw err;
      await record(
        mutation,
        { mutationId: mutation.mutationId, status: 'rejected', code: err.code, error: err.message },
        entityRevision?.revision ?? null
      );
      logger.warn('Sync mutation rejected', { mutationId: mutation.mutationId, code: err.code });
    }
  }

  return { results, nextCursor: await latestCursor(userId) };
}

export async function backfillSyncRevisions(userId: Types.ObjectId): Promise<void> {
  const preferenceExists = await SyncEntityRevision.findOne({
    userId,
    entityType: 'preference',
    entityId: userId.toString(),
  });
  if (!preferenceExists) {
    await SyncEntityRevision.create({
      userId,
      entityType: 'preference',
      entityId: userId.toString(),
      revision: 1,
    });
  }
}
