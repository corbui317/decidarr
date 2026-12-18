import type { Types } from 'mongoose';
import type { AuthUser } from '@decidarr/api-contracts';
import { getOrCreateSettings, Settings, SETTINGS_ID } from './models/Settings';
import { User, type IUser } from './models/User';
import { readPlexServerIdentity } from './services/plex';
import {
  fetchPlexServers,
  fetchPlexUser,
  isPlexUnavailable,
  type PlexServerResource,
} from './services/plex-oauth';
import { assertSafeServiceUrl } from './security/service-url';
import { createLogger } from './logger';
import type { SignInFailureCode } from './auth-errors';
import { encryptSecret } from './secrets';
import { bindUpgradedAdmin } from './migrate';

const logger = createLogger('SignIn');

export type SignInResult =
  | {
      ok: true;
      /** The saved User; the caller issues whichever Session it needs for them. */
      user: IUser;
      /** This Sign-in claimed first-run setup, so this User is now the Admin. */
      setupClaimed: boolean;
    }
  | { ok: false; code: SignInFailureCode };

/** The signed-in User as the auth contract describes them; replies send it as is. */
export function toAuthUser(user: IUser): AuthUser {
  return {
    id: user._id.toString(),
    username: user.plexUsername ?? '',
    isAdmin: user.isAdmin,
    thumb: user.plexThumb,
  };
}

function refuse(code: SignInFailureCode, reason: string, plexUserId?: string): SignInResult {
  logger.warn('Sign-in refused', { code, reason, plexUserId });
  return { ok: false, code };
}

/**
 * Signs a Plex account in: decides whether it is the Admin, an approved Friend or refused,
 * claims first-run setup for the first Admin, and saves the User. The account token is used
 * here once, to read the account's servers; only its access token for this install's server
 * is kept, plus the account token itself for the Admin (ADR 0002). It never sets cookies or
 * issues tokens: each caller issues its own Session from the returned User.
 */
export async function signIn(
  plexAccountToken: string,
  options?: { setupTmdbApiKey?: string }
): Promise<SignInResult> {
  let plexUser;
  try {
    plexUser = await fetchPlexUser(plexAccountToken);
  } catch (err) {
    if (isPlexUnavailable(err)) return refuse('PLEX_UNAVAILABLE', 'Plex.tv service unavailable');
    return refuse('AUTH_FAILED', `Plex authentication failed: ${(err as Error).message}`);
  }

  const settings = await getOrCreateSettings();

  let servers: PlexServerResource[] = [];
  try {
    servers = await fetchPlexServers(plexAccountToken);
  } catch (err) {
    if (isPlexUnavailable(err)) {
      return refuse('PLEX_UNAVAILABLE', 'Plex.tv service unavailable during server discovery');
    }
    logger.error('Server discovery failed', { error: (err as Error).message });
    servers = [];
  }

  const ownedServers = servers.filter((s) => s.owned);
  const candidateServer = !settings.setupComplete ? ownedServers[0] : ownedServers[0] || servers[0];

  let isAdmin = false;
  let isApproved = false;

  if (!settings.setupComplete) {
    if (!candidateServer) {
      return refuse(
        'NO_OWNED_SERVER',
        'No owned Plex Media Server found on account; setup requires an owned server',
        plexUser.id
      );
    }
    isAdmin = true;
    isApproved = true;
  } else {
    if (!settings.plexMachineId && settings.plexServerUrl) {
      // Installs set up by hand before OAuth may not know their server's identity yet. Plex
      // answers /identity without a token; a refusal leaves it unknown and sign-in is refused.
      const machineId = await readPlexServerIdentity(settings.plexServerUrl);
      if (machineId) {
        settings.plexMachineId = machineId;
        await settings.save();
      }
    }

    const adminUser = settings.adminUserId ? await User.findById(settings.adminUserId) : null;
    if (adminUser && servers.some((s) => s.owned && s.clientIdentifier === settings.plexMachineId)) {
      // The account that owns the install's server is the Admin, so an upgraded
      // single-user install's Admin record takes over this account.
      await bindUpgradedAdmin(adminUser, plexUser.id);
    }
    const isServerOwner = adminUser?.plexUserId === plexUser.id;

    if (isServerOwner) {
      isAdmin = true;
      isApproved = true;
    } else if (settings.plexMachineId) {
      const hasAccess = servers.some((s) => s.clientIdentifier === settings.plexMachineId);
      if (!hasAccess) {
        return refuse('NO_SERVER_ACCESS', 'Plex account does not have access to configured server', plexUser.id);
      }
      isApproved = settings.approvedPlexUserIds?.includes(plexUser.id) ?? false;
      if (!isApproved) {
        const existing = await User.findOne({ plexUserId: plexUser.id });
        isApproved = existing?.isApproved ?? false;
      }
      if (!isApproved) {
        return refuse('NOT_APPROVED', 'User not approved for access', plexUser.id);
      }
    } else {
      return refuse('SERVER_MISCONFIGURED', 'Server not fully configured');
    }
  }

  // Server picking: setup takes the first owned server; after setup, this install's server.
  const installServer = settings.setupComplete
    ? servers.find((s) => s.clientIdentifier === settings.plexMachineId)
    : candidateServer;
  const serverToken = installServer?.accessToken;
  if (!installServer || !serverToken) {
    return refuse(
      'NO_SERVER_ACCESS',
      "Plex did not return an access token for this install's server",
      plexUser.id
    );
  }

  // Resolve the server connection for first-run setup before anything is persisted, so a
  // validation failure here never leaves a stale Admin flag on a user record (a half-finished
  // setup must not be hijackable; see spec #18 story 40).
  let setupServerUrl: string | undefined;
  if (!settings.setupComplete && isAdmin && candidateServer) {
    const localConnection = candidateServer.connections.find((c: { local: boolean }) => c.local);
    const connection = localConnection || candidateServer.connections[0];
    const urlCheck = connection ? await assertSafeServiceUrl(connection.uri) : null;
    if (!connection || !urlCheck?.valid) {
      return refuse(
        'SERVER_MISCONFIGURED',
        connection ? `Unsafe Plex server connection: ${urlCheck?.error}` : 'Owned Plex server has no connection',
        plexUser.id
      );
    }
    setupServerUrl = urlCheck.normalized || connection.uri;
  }

  let user = await User.findOne({ plexUserId: plexUser.id });
  if (!user) {
    user = new User({
      plexUserId: plexUser.id,
      plexUsername: plexUser.username,
      plexEmail: plexUser.email,
      plexThumb: plexUser.thumb,
      isAdmin,
      isApproved,
      sessionVersion: 0,
      preferences: {
        theme: settings.uiPreferences?.theme || 'dark',
        defaultMediaType: settings.uiPreferences?.defaultMediaType || 'movie',
        tvSelectionMode: settings.uiPreferences?.tvSelectionMode || 'show',
        animationStyle: settings.uiPreferences?.animationStyle || 'slots',
        animationSpeed: settings.uiPreferences?.animationSpeed || 'normal',
      },
    });
  } else {
    user.plexUsername = plexUser.username;
    user.plexEmail = plexUser.email;
    user.plexThumb = plexUser.thumb;
    user.isAdmin = isAdmin;
    user.isApproved = isApproved || isAdmin;
    user.lastLoginAt = new Date();
    user.tokenValidatedAt = new Date();
  }

  user.setPlexTokens({
    serverToken,
    accountToken: isAdmin ? plexAccountToken : null,
    machineId: installServer.clientIdentifier,
  });
  await user.save();

  let setupClaimed = false;
  if (setupServerUrl && candidateServer) {
    // Setup is claimed in one conditional write, so of two first sign-ins racing each other
    // only one becomes the Admin. The user was saved as Admin above and there is no
    // transaction across the two documents (Mongo here is not a replica set), so a claim
    // that fails or is lost to another account rolls the user's flags back: a failed setup
    // must not leave a stale Admin flag behind (spec #18 story 40).
    let claimError: unknown;
    try {
      const setup: Record<string, unknown> = {
        plexServerUrl: setupServerUrl,
        plexMachineId: candidateServer.clientIdentifier,
        plexUsername: plexUser.username,
        adminUserId: user._id,
        setupComplete: true,
      };
      if (options?.setupTmdbApiKey) {
        setup.tmdbApiKey = encryptSecret(options.setupTmdbApiKey, {
          recordType: 'settings',
          recordId: SETTINGS_ID,
          field: 'tmdbApiKey',
        });
      }
      const result = await Settings.updateOne({ _id: SETTINGS_ID, setupComplete: { $ne: true } }, { $set: setup });
      setupClaimed = result.modifiedCount === 1;
    } catch (err) {
      claimError = err;
    }
    if (!setupClaimed) {
      // An overlapping sign-in by this same account (a second poll) may have claimed setup
      // already, or this claim landed but its reply was lost: then this user is the Admin.
      const stored = await Settings.findById(SETTINGS_ID, { adminUserId: 1, setupComplete: 1 }).lean();
      setupClaimed = !!stored?.setupComplete && String(stored.adminUserId) === String(user._id);
    }
    if (!setupClaimed) {
      await User.updateOne({ _id: user._id }, { $set: { isAdmin: false, isApproved: false } });
      logger.error('Setup failed; rolled back Admin flag', { plexUserId: plexUser.id });
      return refuse(
        'SERVER_MISCONFIGURED',
        claimError
          ? `Failed to complete setup: ${(claimError as Error).message}`
          : 'Setup was completed by another sign-in',
        plexUser.id
      );
    }
    logger.info('Initial setup completed via OAuth', {
      username: plexUser.username,
      machineId: candidateServer.clientIdentifier,
    });
  } else if (isAdmin && !settings.adminUserId) {
    settings.adminUserId = user._id as Types.ObjectId;
    await settings.save();
  }

  return { ok: true, user, setupClaimed };
}
