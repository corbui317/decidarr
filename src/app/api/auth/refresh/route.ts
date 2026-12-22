import { refreshSessionResponseSchema } from '@decidarr/api-contracts';
import { route } from '@/lib/request/route';
import { errorReply } from '@/lib/request/reply';
import { User } from '@/lib/models/User';
import { PlexService } from '@/lib/services/plex';
import { refreshWebSession } from '@/lib/request/session';
import { createLogger } from '@/lib/logger';

const logger = createLogger('API:AuthRefresh');

export const POST = route({ access: 'user', response: refreshSessionResponseSchema }, async ({ session, reply }) => {
  const user = await User.findById(session.userId);
  if (!user) {
    return errorReply(401, { error: 'Session expired' });
  }

  // Proves the user's server access token still works; a refusal surfaces as "sign in again".
  await new PlexService(session.plex.token, session.plex.serverUrl).getLibrarySections();

  user.tokenValidatedAt = new Date();
  await user.save();

  const expiresAt = await refreshWebSession(user);

  logger.debug('Session refreshed', { username: user.plexUsername });
  return reply({ success: true, expiresAt });
});
