import { errorReply } from '@/lib/request/reply';
import { SIGN_IN_ERRORS } from '@/lib/auth-errors';
import { isPlexUnavailable, PlexPinError } from '@/lib/services/plex-oauth';

/**
 * The one table of replies for a Plex sign-in handshake that failed, for the web and mobile
 * routes. Null for anything else. A dead PIN is a 400 to the web poll and a 401 to the mobile
 * exchange, since each client relies on it.
 */
export function plexFailureReply(error: unknown, pinStatus: 400 | 401 = 400) {
  if (isPlexUnavailable(error)) {
    const { message, status } = SIGN_IN_ERRORS.PLEX_UNAVAILABLE;
    return errorReply(status, { error: message, code: 'PLEX_UNAVAILABLE' });
  }
  if (error instanceof PlexPinError) {
    return errorReply(pinStatus, {
      error: 'Plex authorization expired or was invalid. Please try again.',
      code: 'PLEX_PIN_EXPIRED',
    });
  }
  return null;
}
