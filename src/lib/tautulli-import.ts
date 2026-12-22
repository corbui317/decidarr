import { DomainError } from './request/errors';
import type { Session } from './request/session';
import { getOrCreateSettings } from './models/Settings';
import { TautulliService, type TautulliHistoryItem } from './services/tautulli';
import { importWatchedFromTautulli } from './user-data';
import { isRealPlexUserId } from './plex-user-id';
import { createLogger } from './logger';

const logger = createLogger('TautulliImport');

/** The latest of `plays` for each title `keyOf` names; a play without a key is left out. */
function latestByTitle(
  plays: TautulliHistoryItem[],
  keyOf: (play: TautulliHistoryItem) => string | undefined
): Map<string, TautulliHistoryItem> {
  const latest = new Map<string, TautulliHistoryItem>();
  for (const play of plays) {
    const key = keyOf(play);
    if (key && play.stopped > (latest.get(key)?.stopped ?? -Infinity)) latest.set(key, play);
  }
  return latest;
}

/** A Tautulli call, its failure reported as Tautulli being unavailable. */
async function fromTautulli<T>(call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (err) {
    logger.warn('Cannot read from Tautulli', { error: (err as Error).message });
    throw new DomainError('INTEGRATION_UNAVAILABLE');
  }
}

/** The configured Tautulli, once it has answered. */
async function connectToTautulli() {
  const settings = await getOrCreateSettings();
  if (!settings.tautulliEnabled) {
    throw new DomainError('VALIDATION_FAILED', 'Tautulli sync is not enabled');
  }
  if (!settings.tautulliUrl) {
    throw new DomainError(
      'VALIDATION_FAILED',
      'Tautulli URL is not configured. Save your Tautulli URL in settings first.'
    );
  }
  const apiKey = settings.getDecryptedTautulliKey();
  if (!apiKey) {
    throw new DomainError('VALIDATION_FAILED', 'Tautulli API key not configured');
  }

  const service = new TautulliService(settings.tautulliUrl, apiKey);
  const connection = await service.testConnection();
  if (!connection.success) {
    logger.warn('Cannot reach Tautulli', { tautulliUrl: settings.tautulliUrl, error: connection.error });
    throw new DomainError('INTEGRATION_UNAVAILABLE');
  }
  return { service, settings };
}

/**
 * Marks as watched, for the Session's own user, every movie and show Tautulli has a
 * finished play of under their Plex user id, dated by the latest one. An episode play
 * counts for its show. Importing the same history again changes nothing.
 */
export async function importTautulliHistory(session: Pick<Session, 'userId' | 'plexUserId' | 'isAdmin'>) {
  const { service, settings } = await connectToTautulli();

  // Tautulli's user_id is the Plex account id for a Plex-synced user.
  const plexAccountId = isRealPlexUserId(session.plexUserId) ? Number(session.plexUserId) : null;
  const known =
    plexAccountId !== null &&
    (await fromTautulli(service.getUsers())).some((user) => user.user_id === plexAccountId);
  if (!known) {
    throw new DomainError('NOT_FOUND', 'Could not find your Plex user in Tautulli history');
  }

  // Both histories are read in full before anything is written.
  const moviePlays = await fromTautulli(service.getWatchHistoryPaged(plexAccountId, 'movie'));
  const episodePlays = await fromTautulli(service.getWatchHistoryPaged(plexAccountId, 'episode'));
  const movies = latestByTitle(moviePlays, (play) => play.rating_key);
  const shows = latestByTitle(episodePlays, (play) => play.grandparent_rating_key);

  const imports = [
    ...Array.from(movies, ([plexId, play]) => ({ plexId, mediaType: 'movie' as const, title: play.title, play })),
    ...Array.from(shows, ([plexId, play]) => ({
      plexId,
      mediaType: 'show' as const,
      title: play.grandparent_title || play.title,
      play,
    })),
  ];
  for (const { play, ...title } of imports) {
    await importWatchedFromTautulli(session, {
      ...title,
      watchedAt: new Date(play.stopped * 1000),
      plexUserId: play.user_id,
      plexUsername: play.user,
    });
  }

  settings.tautulliLastSync = new Date();
  await settings.save();

  const counts = { synced: imports.length, movies: movies.size, shows: shows.size };
  logger.info('Tautulli sync completed', counts);
  return { ...counts, lastSync: settings.tautulliLastSync };
}
