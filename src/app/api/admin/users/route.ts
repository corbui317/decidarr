import { adminUsersListResponseSchema, type PlexFriendUser } from '@decidarr/api-contracts';
import { route } from '@/lib/request/route';
import { getOrCreateSettings } from '@/lib/models/Settings';
import { User } from '@/lib/models/User';
import { fetchPlexFriends } from '@/lib/services/plex-oauth';
import { IntegrationError } from '@/lib/integrations/client';
import { createLogger } from '@/lib/logger';

// Reads the session and database on every request; never prerender at build time.
export const dynamic = 'force-dynamic';

const logger = createLogger('API:AdminUsers');

/** The Admin's plex.tv account token, which listing Friends needs; null when it is missing or unreadable. */
async function readAdminAccountToken(userId: unknown): Promise<string | null> {
  try {
    return (await User.findById(userId))?.getAccountToken() ?? null;
  } catch {
    return null;
  }
}

/** The Admin's Friends as plex.tv lists them, or why they could not be loaded. */
async function loadFriends(adminId: unknown) {
  const accountToken = await readAdminAccountToken(adminId);
  if (!accountToken) {
    logger.warn('No readable Plex account token for the Admin; listing known people only');
    return { friends: [], problem: 'sign_in' as const };
  }
  try {
    return { friends: await fetchPlexFriends(accountToken), problem: undefined };
  } catch (err) {
    logger.warn('Failed to fetch Plex friends', { error: (err as Error).message });
    // Only a refused token is fixed by signing in again.
    const refused = err instanceof IntegrationError && (err.status === 401 || err.status === 403);
    return { friends: [], problem: refused ? ('sign_in' as const) : ('unreachable' as const) };
  }
}

export const GET = route({ access: 'admin', response: adminUsersListResponseSchema }, async ({ session, reply }) => {
  const settings = await getOrCreateSettings();
  const { friends, problem } = await loadFriends(session.userId);
  const dbUsers = await User.find({ isAdmin: false }).lean();
  const approvedSet = new Set(settings.approvedPlexUserIds || []);

  const friendMap = new Map<string, PlexFriendUser>();
  for (const f of friends) {
    friendMap.set(f.id, {
      id: f.id,
      username: f.username,
      thumb: f.thumb,
      isApproved: approvedSet.has(f.id),
    });
  }

  for (const u of dbUsers) {
    if (!friendMap.has(u.plexUserId)) {
      friendMap.set(u.plexUserId, {
        id: u.plexUserId,
        username: u.plexUsername || u.plexUserId,
        thumb: u.plexThumb,
        isApproved: u.isApproved || approvedSet.has(u.plexUserId),
      });
    }
  }

  // Someone approved who never signed in is known only by id; without Plex's list, show that
  // so their access can still be revoked.
  if (problem) {
    for (const id of approvedSet) {
      if (!friendMap.has(id)) {
        friendMap.set(id, { id, username: `Plex user ${id}`, isApproved: true });
      }
    }
  }

  const users = Array.from(friendMap.values()).sort((a, b) =>
    a.username.localeCompare(b.username)
  );

  logger.debug('Listed users', { count: users.length });
  return reply({ users, friendsProblem: problem });
});
