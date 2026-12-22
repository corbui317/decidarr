import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { clearDatabase } from '../helpers/mongo';
import { seedConfiguredSettings, authenticateTestSession, clearTestCookies, createJsonRequest } from '../helpers/auth';
import { fakeIntegrations, plexSections, TMDB, type SentRequest } from '../helpers/fake-integrations';
import { chunkedStorage } from '@/lib/library/chunked-storage';
import { POST as spin } from '@/app/api/selection/random/route';
import { GET as getLibraryItems } from '@/app/api/library/[id]/items/route';

interface PlexTitle {
  ratingKey: string;
  title: string;
  year?: number;
  rating?: number;
  contentRating?: string;
  studio?: string;
  Guid?: { id: string }[];
}

type SearchResult = { id: number; title: string; release_date?: string };

/** One movie library holding `titles`, and a TMDb whose search answers with `search(query)`. */
function fakePlexAndTmdb(titles: PlexTitle[], search: (query: string) => SearchResult[] = () => []) {
  return fakeIntegrations(({ url }) => {
    if (url.origin === new URL(TMDB).origin) {
      const path = url.pathname.slice(new URL(TMDB).pathname.length);
      if (path === '/search/movie') return Response.json({ results: search(url.searchParams.get('query')!) });
      if (path.endsWith('/release_dates')) {
        return Response.json({ results: [{ iso_3166_1: 'US', release_dates: [{ certification: 'PG' }] }] });
      }
      return Response.json({ vote_average: 8, production_companies: [{ name: 'Studio' }] });
    }
    if (url.pathname === '/library/sections') return plexSections([{ id: '1', title: 'Movies', type: 'movie' }]);
    if (url.pathname === '/library/sections/1/all') return Response.json({ MediaContainer: { Metadata: titles } });
    return new Response('not found', { status: 404 });
  });
}

async function sync() {
  const res = await getLibraryItems(new NextRequest('http://localhost/api/library/1/items?forceRefresh=true') as never, {
    params: Promise.resolve({ id: '1' }),
  });
  expect(res.status).toBe(200);
  const [library] = await chunkedStorage.readLibraries('machine-1', ['1']);
  return library.items;
}

const tmdbPaths = (sent: SentRequest[]) =>
  sent.filter((r) => r.url.origin === new URL(TMDB).origin).map((r) => r.url.pathname.replace('/3', ''));
const searched = (sent: SentRequest[]) =>
  sent.filter((r) => r.url.pathname.endsWith('/search/movie')).map((r) => r.url.searchParams.get('query')!);

describe('TMDb enrichment over successive syncs', () => {
  beforeEach(async () => {
    await clearDatabase();
    clearTestCookies();
    await seedConfiguredSettings({ tmdbApiKey: 'tmdb-test-key-abcdefgh' });
    await authenticateTestSession();
  });

  afterEach(() => vi.useRealTimers());

  it('tries every title of a large unmatchable library, 50 per sync', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const titles = Array.from({ length: 120 }, (_, i) => ({ ratingKey: String(i), title: `Home video ${i}` }));
    const { sent } = fakePlexAndTmdb(titles);

    for (let day = 0; day < 3; day++) {
      await sync();
      expect(searched(sent)).toHaveLength(50 * (day + 1));
      vi.setSystemTime(Date.now() + 25 * 60 * 60 * 1000);
    }

    expect(new Set(searched(sent).slice(0, 120)).size).toBe(120);
  });

  it('spends no place on a title that needs nothing, and looks a known id up without searching', async () => {
    const complete = Array.from({ length: 50 }, (_, i) => ({
      ratingKey: String(i),
      title: `Complete ${i}`,
      rating: 7,
      contentRating: 'R',
      studio: 'A24',
      Guid: [{ id: `tmdb://${100 + i}` }],
    }));
    const { sent } = fakePlexAndTmdb([...complete, { ratingKey: '99', title: 'Heat', Guid: [{ id: 'tmdb://949' }] }]);

    const items = await sync();

    expect(tmdbPaths(sent).sort()).toEqual(['/movie/949', '/movie/949/release_dates']);
    expect(items.find((item) => item.plexId === '99')).toMatchObject({ rating: 8, contentRating: 'PG', studio: 'Studio' });
  });

  it('gives a fully described title without an id its id', async () => {
    fakePlexAndTmdb([{ ratingKey: '1', title: 'Heat', rating: 7, contentRating: 'R', studio: 'WB' }], () => [
      { id: 949, title: 'Heat' },
    ]);

    expect((await sync())[0].tmdbId).toBe('949');
  });

  it.each([
    ['another title', 'Home Movie', 2020, { id: 1, title: 'The Quiet Man', release_date: '2020-01-01' }],
    ['the right title, decades apart', 'Home Movie', 2020, { id: 1, title: 'Home Movie', release_date: '1950-01-01' }],
  ])('uses no result with %s', async (_name, title, year, result) => {
    fakePlexAndTmdb([{ ratingKey: '1', title, year }], () => [result]);

    const [item] = await sync();

    expect(item.tmdbId ?? null).toBeNull();
    expect(item.rating ?? null).toBeNull();
  });

  it('matches across differences in case, punctuation and accents', async () => {
    fakePlexAndTmdb([{ ratingKey: '1', title: 'AMELIE: the movie', year: 2001 }], () => [
      { id: 5, title: 'Something else', release_date: '2001-01-01' },
      { id: 194, title: 'Amélie - The Movie', release_date: '2002-01-01' },
    ]);

    expect((await sync())[0].tmdbId).toBe('194');
  });

  it('drops what it found for a title once Plex matches it to something else', async () => {
    fakePlexAndTmdb([{ ratingKey: '1', title: 'Heat' }], () => [{ id: 949, title: 'Heat' }]);
    expect((await sync())[0]).toMatchObject({ tmdbId: '949', contentRating: 'PG' });

    // Fix Match in Plex: the same ratingKey, another title, which TMDb does not know.
    fakePlexAndTmdb([{ ratingKey: '1', title: 'Home video' }]);
    const [item] = await sync();

    expect([item.tmdbId ?? null, item.contentRating ?? null, item.studio ?? null]).toEqual([null, null, null]);
  });

  it('does not treat marks that change a word as accents', async () => {
    fakePlexAndTmdb([{ ratingKey: '1', title: 'がき' }], () => [{ id: 7, title: 'かき' }]);

    expect((await sync())[0].tmdbId ?? null).toBeNull();
  });

  it('shows the TMDb score of a spun title by its id, whatever Plex calls it', async () => {
    const heat = { ratingKey: '1', title: 'Heat (Director’s title)', Guid: [{ id: 'tmdb://949' }] };
    fakeIntegrations(({ url }) => {
      if (url.pathname === '/library/sections') return plexSections([{ id: '1', title: 'Movies', type: 'movie' }]);
      if (url.pathname.startsWith('/library/')) return Response.json({ MediaContainer: { Metadata: [heat] } });
      if (url.pathname === '/3/movie/949') return Response.json({ id: 949, title: 'Heat', vote_average: 8.3 });
      return Response.json({ results: [] });
    });

    const res = await spin(
      createJsonRequest('http://localhost/api/selection/random', 'POST', {
        libraryIds: ['1'],
        mediaType: 'movie',
        filters: {},
      }) as never
    );

    expect((await res.json()).selection.tmdb).toMatchObject({ voteAverage: 8.3 });
  });
});
