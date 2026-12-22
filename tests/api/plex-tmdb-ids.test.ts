import { describe, it, expect, beforeEach } from 'vitest';
import { clearDatabase } from '../helpers/mongo';
import { seedConfiguredSettings, authenticateTestSession, clearTestCookies, createJsonRequest } from '../helpers/auth';
import { fakeIntegrations, plexSections } from '../helpers/fake-integrations';
import { chunkedStorage } from '@/lib/library/chunked-storage';
import { POST as poolCountPost } from '@/app/api/selection/pool-count/route';

const TITLES = [
  { ratingKey: '1', title: 'Modern agent', id: '603', Guid: [{ id: 'imdb://tt0133093' }, { id: 'tmdb://603' }, { id: 'tvdb://169' }] },
  { ratingKey: '2', title: 'Legacy agent', id: '604', guid: 'com.plexapp.agents.themoviedb://604?lang=en' },
  { ratingKey: '3', title: 'No TMDb id', id: undefined, Guid: [{ id: 'imdb://tt0000603' }, { id: 'tvdb://605' }] },
];

/** Plex lists a title's external `Guid` entries only when asked with includeGuids=1. */
function fakePlexAndOverseerr() {
  fakeIntegrations(({ url }) => {
    if (url.pathname === '/library/sections') return plexSections([{ id: '1', title: 'Movies', type: 'movie' }]);
    if (url.pathname === '/library/sections/1/all') {
      const asked = url.searchParams.get('includeGuids') === '1';
      return Response.json({
        MediaContainer: {
          Metadata: TITLES.map(({ ratingKey, title, guid, Guid }) => ({
            ratingKey,
            title,
            guid: guid ?? `plex://movie/${ratingKey}`,
            ...(asked && Guid ? { Guid } : {}),
          })),
        },
      });
    }
    if (url.pathname.endsWith('/media')) {
      return Response.json({ pageInfo: { pages: 1 }, results: [{ tmdbId: 603, mediaType: 'movie', status: 5 }] });
    }
    return new Response('not found', { status: 404 });
  });
}

describe('TMDb ids from Plex', () => {
  beforeEach(async () => {
    await clearDatabase();
    clearTestCookies();
    const settings = await seedConfiguredSettings();
    settings.overseerrUrl = 'http://overseerr.example';
    settings.overseerrApiKey = 'overseerr-test-key-abcdefgh';
    settings.overseerrFilterEnabled = true;
    await settings.save();
    await authenticateTestSession();
    fakePlexAndOverseerr();
  });

  it('stores each id and keeps an available title out of the Pool, with no TMDb key', async () => {
    const res = await poolCountPost(
      createJsonRequest('http://localhost/api/selection/pool-count', 'POST', {
        libraryIds: ['1'],
        mediaType: 'movie',
        filters: {},
      }) as never
    );

    expect(await res.json()).toMatchObject({ totalItems: 3, matchingItems: 2 });
    const [library] = await chunkedStorage.readLibraries('machine-1', ['1']);
    expect(library.items.map((item) => item.tmdbId ?? undefined)).toEqual(TITLES.map((title) => title.id));
  });
});
