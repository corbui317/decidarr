import { errorReply } from '@/lib/request/reply';
import { SIGN_IN_ERRORS } from '@/lib/auth-errors';
import { isPlexUnavailable, PlexPinError } from '@/lib/services/plex-oauth';

/** What each client gets: each relies on its own dead-PIN status, and shows the outage text it always has. */
const CLIENTS = {
  web: { pinStatus: 400, unavailable: SIGN_IN_ERRORS.PLEX_UNAVAILABLE.message },
  mobile: { pinStatus: 401, unavailable: 'Plex.tv is unavailable. Please try again later.' },
} as const;

/**
 * The one table of replies for a Plex sign-in handshake that failed, for the web and mobile
 * routes. Null for anything else.
 */
export function plexFailureReply(error: unknown, client: keyof typeof CLIENTS) {
  const { pinStatus, unavailable } = CLIENTS[client];
  if (isPlexUnavailable(error)) {
    return errorReply(503, { error: unavailable, code: 'PLEX_UNAVAILABLE' });
  }
  if (error instanceof PlexPinError) {
    return errorReply(pinStatus, {
      error: 'Plex authorization expired or was invalid. Please try again.',
      code: 'PLEX_PIN_EXPIRED',
    });
  }
  return null;
}
