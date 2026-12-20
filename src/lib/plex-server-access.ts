import type { Types } from 'mongoose';
import { DomainError } from './request/errors';
import { IntegrationError } from './integrations/client';
import { User, userTokenLocation, type IUser } from './models/User';
import { Settings, SETTINGS_ID, type ISettings } from './models/Settings';
import { encryptSecret } from './secrets';
import { fetchPlexServers, type PlexServerResource } from './services/plex-oauth';
import { readPlexServerIdentity } from './services/plex';
import { createLogger } from './logger';

const logger = createLogger('PlexServerAccess');

/**
 * Plex server access (ADR 0002): which Plex server is this install's, and how a user's plex.tv
 * account token becomes the access token for it. Sign-in, the Admin's server change and the
 * startup token exchange all go through here so the rule is written once.
 */

/** This install's server among the servers a plex.tv account can see; undefined when it has no access. */
export function findInstallServer(servers: PlexServerResource[], machineId: string | undefined): PlexServerResource | undefined {
  return machineId ? servers.find((server) => server.clientIdentifier === machineId) : undefined;
}

/**
 * The account's access token for the server `machineId`, or null when the account has no access.
 * Throws the IntegrationError of plex.tv when it refuses the account token (401) or cannot be reached.
 */
export async function fetchServerToken(accountToken: string, machineId: string): Promise<string | null> {
  return findInstallServer(await fetchPlexServers(accountToken), machineId)?.accessToken ?? null;
}

/**
 * Learns the identity of the install's configured server when it is not stored yet. Installs set
 * up by hand before OAuth may not know it. Plex answers /identity without a token; a refusal
 * leaves it unknown. Never overwrites an identity that is stored, even by a concurrent caller.
 */
export async function learnInstallIdentity(settings: ISettings): Promise<string | undefined> {
  if (settings.plexMachineId || !settings.plexServerUrl) return settings.plexMachineId;
  const machineId = await readPlexServerIdentity(settings.plexServerUrl);
  if (!machineId) return undefined;
  await Settings.updateOne({ _id: SETTINGS_ID, plexMachineId: { $exists: false } }, { $set: { plexMachineId: machineId } });
  settings.plexMachineId = (await Settings.findById(SETTINGS_ID, { plexMachineId: 1 }).lean())?.plexMachineId;
  return settings.plexMachineId;
}

/**
 * The fields to $set on a user so their stored tokens are bound to the server `machineId`; for
 * writes that must be conditional on the stored value, where `user.setPlexTokens` cannot be used.
 * A Friend's account token is never stored.
 */
export function serverTokenFields(
  user: Pick<IUser, '_id'>,
  tokens: { serverToken: string; accountToken: string | null; machineId: string }
): Record<string, string> {
  const set: Record<string, string> = {
    plexServerToken: encryptSecret(tokens.serverToken, userTokenLocation(user, 'plexServerToken')),
    plexServerMachineId: tokens.machineId,
  };
  if (tokens.accountToken) {
    set.plexAccountToken = encryptSecret(tokens.accountToken, userTokenLocation(user, 'plexAccountToken'));
  }
  return set;
}

/**
 * Points the install at the Plex server answering at `serverUrl` (ADR 0002). The same server at a
 * new address keeps every token. A different server gets the Admin's access token for it, fetched
 * with their stored account token, and every token for any other server is deleted, so everyone
 * else signs in again. A failure throws before anything is written. The caller saves `settings`.
 */
export async function setPlexServer(settings: ISettings, serverUrl: string, adminId: Types.ObjectId): Promise<void> {
  const machineId = await readPlexServerIdentity(serverUrl);
  if (!machineId) {
    throw new DomainError('VALIDATION_FAILED', 'No Plex server answered at that URL');
  }
  if (machineId !== settings.plexMachineId) {
    await moveToServer(machineId, adminId);
  }
  settings.plexServerUrl = serverUrl;
  settings.plexMachineId = machineId;
}

async function moveToServer(machineId: string, adminId: Types.ObjectId): Promise<void> {
  const admin = await User.findById(adminId);
  let accountToken: string | null = null;
  try {
    accountToken = admin?.getAccountToken() ?? null;
  } catch {
    // Unreadable after a secret change: signing in again stores a fresh one.
  }
  if (!admin || !accountToken) {
    throw new DomainError('PLEX_SIGN_IN_REQUIRED');
  }

  let serverToken: string | null;
  try {
    serverToken = await fetchServerToken(accountToken, machineId);
  } catch (err) {
    if (err instanceof IntegrationError && err.status === 401) {
      throw new DomainError('PLEX_SIGN_IN_REQUIRED');
    }
    throw new DomainError('INTEGRATION_UNAVAILABLE', 'Plex.tv could not be reached, so the Plex server was not changed');
  }
  if (!serverToken) {
    throw new DomainError('VALIDATION_FAILED', 'Your Plex account has no access to the Plex server at that URL');
  }

  admin.setPlexTokens({ serverToken, accountToken, machineId });
  await admin.save();
  const removed = await User.updateMany(
    { plexServerMachineId: { $ne: machineId } },
    { $unset: { plexServerToken: 1, plexServerMachineId: 1 } }
  );
  logger.info('Moved to a different Plex server; other users must sign in again', {
    machineId,
    tokensRemoved: removed.modifiedCount,
  });
}
