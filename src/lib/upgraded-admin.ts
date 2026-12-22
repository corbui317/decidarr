import type mongoose from 'mongoose';
import type { ISettings } from './models/Settings';
import { User, userTokenLocation, type IUser } from './models/User';
import { encryptSecret } from './secrets';
import { isRealPlexUserId } from './plex-user-id';
import { dropNameMatchedTautulliHistory } from './tautulli-history';
import { startingPreferences } from './user-data/preferences';
import { normalizeSpinHistoryPreferences } from './user-data/spin-history';
import { createLogger } from './logger';

const logger = createLogger('UpgradedAdmin');

/**
 * The Admin of an install upgraded from single-user Decidarr: the existing record if an
 * earlier or interrupted upgrade left one, else a new one under a stand-in Plex user id
 * made from the install's Plex username, which the first Sign-in replaces.
 */
export async function findOrCreateUpgradedAdmin(settings: ISettings, legacyToken: string): Promise<IUser> {
  const name = settings.plexUsername!;
  const standIn = `migrated-${name}`;
  const olderForm = settings.plexMachineId ? `legacy-${name}` : name;
  const existing = await User.findOne({ plexUserId: { $in: [standIn, olderForm] } });
  if (existing) return existing;

  const admin = new User({
    plexUserId: standIn,
    plexUsername: name,
    isAdmin: true,
    isApproved: true,
    sessionVersion: 0,
    preferences: {
      ...startingPreferences(settings.uiPreferences),
      // Single-user installs kept these on the settings document; the stored copy there is left as is.
      spinHistory: normalizeSpinHistoryPreferences(settings.get('spinHistoryPreferences')),
    },
  });
  // Stored as a legacy account token so the migration's token exchange treats it like any other.
  admin.plexToken = encryptSecret(legacyToken, userTokenLocation(admin, 'plexToken'));
  await admin.save();
  return admin;
}

/**
 * Gives the upgraded Admin their real Plex user id, at the first Sign-in by the account
 * that owns the install's server. The caller has proved that ownership; this only changes
 * an `admin` still under a stand-in, and only if no other User holds `plexUserId`. Their
 * Tautulli history could not be verified while their id was unknown (issue #60), so it is
 * re-checked right away rather than at the next restart. Returns whether it bound.
 */
export async function bindUpgradedAdmin(admin: IUser, plexUserId: string): Promise<boolean> {
  if (isRealPlexUserId(admin.plexUserId) || (await User.exists({ plexUserId }))) return false;
  admin.plexUserId = plexUserId;
  await admin.save();
  await dropNameMatchedTautulliHistory(admin._id as mongoose.Types.ObjectId);
  logger.info('Bound the upgraded Admin to their Plex account', { plexUserId });
  return true;
}
