import type mongoose from 'mongoose';
import { User } from './models/User';
import { WatchedItem } from './models/WatchedItem';
import { dropTautulliAttribution } from './user-data';
import { isRealPlexUserId } from './plex-user-id';
import { createLogger } from './logger';

const logger = createLogger('TautulliHistory');

/**
 * Keeps a stored Tautulli play only when its recorded Tautulli user id equals its owner's
 * own numeric Plex user id (issue #60); the friendly-name match this replaced never
 * recorded a reliable id to check against, so every such play, including one with no
 * recorded id at all, is unreliably attributed. A manual mark is kept as that mark with
 * the Tautulli fields stripped; everything else is deleted through the user-data store,
 * so each loss emits a sync change mobile clients see. An owner whose Plex user id is
 * still a stand-in is left alone until a real Sign-in gives them one,
 * so nothing here is ever guessed at. Re-running finds nothing left to drop.
 *
 * Scoped to every owner at startup, or to one owner right after a Sign-in binds their real
 * Plex user id (`bindUpgradedAdmin`), through this one function, so an
 * owner whose id becomes known between restarts does not wait for the next one.
 */
export async function dropNameMatchedTautulliHistory(ownerId?: mongoose.Types.ObjectId): Promise<void> {
  const filter = ownerId ? { source: 'tautulli', userId: ownerId } : { source: 'tautulli' };
  const items = await WatchedItem.find(filter, { userId: 1, plexId: 1, plexUserId: 1, markedManually: 1 });
  if (items.length === 0) return;

  const ownerIds = Array.from(new Set(items.map((item) => item.userId.toString())));
  const owners = await User.find({ _id: { $in: ownerIds } }, { plexUserId: 1 });
  const ownerPlexUserId = new Map(owners.map((owner) => [owner._id.toString(), owner.plexUserId]));

  let dropped = 0;
  let keptAsManual = 0;
  for (const item of items) {
    const rawPlexUserId = ownerPlexUserId.get(item.userId.toString());
    if (rawPlexUserId === undefined || !isRealPlexUserId(rawPlexUserId)) continue;
    if (item.plexUserId === Number(rawPlexUserId)) continue;

    await dropTautulliAttribution(item);
    if (item.markedManually) keptAsManual += 1;
    else dropped += 1;
  }

  if (dropped > 0 || keptAsManual > 0) {
    logger.info('Dropped name-matched Tautulli history', { dropped, keptAsManual, ownerId: ownerId?.toString() });
  }
}
