import { route } from '@/lib/request/route';
import { tmdbApiKey } from '@/lib/integration-settings';
import { errorReply } from '@/lib/request/reply';
import { getOrCreateSettings } from '@/lib/models/Settings';
import { PlexService, type PlexEpisode } from '@/lib/services/plex';
import { TMDbService } from '@/lib/services/tmdb';
import { loadPool, POOL_PROBLEMS } from '@/lib/selection/pool';
import { recordSpin } from '@/lib/user-data';
import { resolveItemImageUrls, sanitizeLibraryItemForClient } from '@/lib/plex-image';
import { selectionRequestBodySchema, selectionResultResponseSchema } from '@decidarr/api-contracts';
import type { SelectionResultResponse, TmdbMatch } from '@decidarr/api-contracts';

export const POST = route(
  { access: 'user', body: selectionRequestBodySchema, response: selectionResultResponseSchema },
  async ({ session, body, reply }) => {
    const { mediaType, filters } = body;
    const tvSelectionMode = mediaType === 'show' ? body.tvSelectionMode : undefined;

    const pool = await loadPool(session, body);
    if (pool.problem) {
      const { status, error, suggestion } = POOL_PROBLEMS[pool.problem];
      return errorReply(status, { error, code: pool.problem, ...(suggestion && { suggestion }) });
    }

    const picked = pool.pick();
    if (!picked) {
      return errorReply(404, {
        error: 'No items match your filters',
        code: 'NO_ITEMS_MATCH_FILTERS',
        suggestion: 'Try adjusting your filters',
      });
    }

    const settings = await getOrCreateSettings();
    const plexService = new PlexService(session.plex.token, session.plex.serverUrl, settings.plexMachineId);
    const fullDetails = await plexService.getItemMetadata(picked.plexId);

    // The pool stays a pool of shows: the episode is drawn evenly from the picked one, if it has any.
    let drawn: PlexEpisode | undefined;
    if (tvSelectionMode === 'episode') {
      const episodes = await plexService.getShowEpisodes(picked.plexId);
      drawn = episodes[Math.floor(Math.random() * episodes.length)];
    }
    const episode = drawn && {
      seasonNumber: drawn.seasonNumber,
      episodeNumber: drawn.episodeNumber,
      title: drawn.title,
    };
    const playLinks = plexService.buildPlayLinks(drawn?.plexId ?? picked.plexId);

    let tmdb: TmdbMatch | null = null;
    const apiKey = tmdbApiKey(settings);
    if (apiKey) {
      const service = new TMDbService(apiKey);
      const tmdbId = fullDetails.tmdbId ?? picked.tmdbId;
      const match =
        (tmdbId ? await service.lookup(Number(tmdbId), mediaType) : null) ??
        (await service.matchPlexItem(fullDetails.title, fullDetails.year, mediaType));
      tmdb = match && { voteAverage: match.voteAverage, overview: match.overview };
    }

    const selection: SelectionResultResponse['selection'] = {
      ...sanitizeLibraryItemForClient({
        ...fullDetails,
        type: fullDetails.type ?? mediaType,
        overseerrStatus: picked.overseerrStatus ?? null,
      }),
      tmdb,
    };

    // The server records every spin it answers, whichever client asked, so clients never record it.
    await recordSpin(session, {
      plexId: selection.plexId,
      title: selection.title,
      mediaType,
      thumbPath: selection.thumbPath,
      year: selection.year,
      libraryIds: pool.libraryIds,
      filtersSnapshot: filters,
      tvSelectionMode,
      episode,
      poolSizeAtSpin: pool.count,
    });

    // The cached title and the fresh one can differ, so neither may appear among the others.
    const otherTitles = pool.others([picked.title, selection.title], 6).map((item) => ({
      title: item.title,
      thumbPath: resolveItemImageUrls(item).thumbPath,
    }));

    return reply({
      selection,
      otherTitles,
      episode,
      playLinks,
      stats: { totalMatches: pool.count },
      tvSelectionMode: body.tvSelectionMode,
    });
  }
);
