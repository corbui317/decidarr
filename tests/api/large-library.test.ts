import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { clearDatabase } from '../helpers/mongo';
import {
  seedConfiguredSettings,
  seedTestUser,
  authenticateTestSession,
  clearTestCookies,
  createJsonRequest,
  TEST_SERVER_TOKEN,
} from '../helpers/auth';
import { fakeIntegrations, plexSections, TEST_PLEX_SERVER } from '../helpers/fake-integrations';
import type { IUser } from '@/lib/models/User';

import { GET as itemsGet } from '@/app/api/library/[id]/items/route';
import { GET as genresGet } from '@/app/api/library/genres/route';
import { GET as filterOptionsGet } from '@/app/api/library/filter-options/route';
import { POST as poolCountPost } from '@/app/api/selection/pool-count/route';
import { POST as randomPost } from '@/app/api/selection/random/route';

/** Above the size whose one embedded library document passed MongoDB's 16 MB limit (about 25,000 titles). */
const TITLES = 50_000;
const RATINGS = ['G', 'PG', 'PG-13', 'R'];
const GENRES = ['Action', 'Comedy', 'Drama', 'Horror', 'Sci-Fi', 'Thriller'];
const FRIEND_SERVER_TOKEN = 'friend-server-token-abcdefghijk';

/** One title as Plex lists it, with the metadata a typical movie carries. */
function plexMovie(index: number) {
  const ratingKey = String(100_000 + index);
  return {
    ratingKey,
    type: 'movie',
    title: `Movie number ${index}`,
    year: 1950 + (index % 75),
    guid: `plex://movie/${ratingKey.padStart(24, '0')}`,
    Guid: [{ id: `tmdb://${index + 1}` }, { id: `imdb://tt${String(index).padStart(7, '0')}` }],
    thumb: `/library/metadata/${ratingKey}/thumb/1700000000`,
    summary: `A typical plot summary for movie ${index}. `.repeat(8),
    rating: 1 + (index % 90) / 10,
    duration: 5_400_000 + index,
    contentRating: RATINGS[index % RATINGS.length],
    studio: `Studio ${index % 300}`,
    addedAt: 1_600_000_000 + index,
    Genre: [{ tag: GENRES[index % GENRES.length] }, { tag: GENRES[(index + 1) % GENRES.length] }],
  };
}

const LIBRARY = Array.from({ length: TITLES }, (_, index) => plexMovie(index));
/** The Admin shares every title but R-rated ones with the Friend. */
const FRIEND_VIEW = LIBRARY.filter((movie) => movie.contentRating !== 'R');

function fakeLargePlex() {
  const views: Record<string, typeof LIBRARY> = { [TEST_SERVER_TOKEN]: LIBRARY, [FRIEND_SERVER_TOKEN]: FRIEND_VIEW };
  return fakeIntegrations(({ url, headers }) => {
    const view = views[headers.get('X-Plex-Token') ?? ''];
    if (url.origin !== TEST_PLEX_SERVER || !view) return new Response('unauthorized', { status: 401 });
    if (url.pathname === '/library/sections') return plexSections([{ id: 'lib-1', title: 'Movies', type: 'movie' }]);
    if (url.pathname === '/library/sections/lib-1/all') return Response.json({ MediaContainer: { Metadata: view } });
    // Spin fetches the picked title's details.
    const index = Number(url.pathname.match(/^\/library\/metadata\/(\d+)$/)?.[1]) - 100_000;
    if (view.includes(LIBRARY[index])) return Response.json({ MediaContainer: { Metadata: [LIBRARY[index]] } });
    return new Response('not found', { status: 404 });
  });
}

const selection = { libraryIds: ['lib-1'], mediaType: 'movie', filters: {} };

async function loadItems() {
  const res = await itemsGet(new NextRequest('http://localhost/api/library/lib-1/items') as never, {
    params: Promise.resolve({ id: 'lib-1' }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as { items: { plexId: string; contentRating: string }[] };
}

async function getJson(handler: (req: NextRequest) => Promise<Response>, path: string) {
  const res = await handler(new NextRequest(`http://localhost${path}?libraryIds=lib-1`));
  expect(res.status).toBe(200);
  return res.json();
}

async function poolCount() {
  const res = await poolCountPost(createJsonRequest('http://localhost/api/selection/pool-count', 'POST', selection) as never);
  expect(res.status).toBe(200);
  return (await res.json()) as { totalItems: number; matchingItems: number };
}

async function spin() {
  const res = await randomPost(createJsonRequest('http://localhost/api/selection/random', 'POST', selection) as never);
  expect(res.status).toBe(200);
  return (await res.json()) as { selection: { plexId: string }; stats: { totalMatches: number } };
}

describe(`A library of ${TITLES.toLocaleString('en')} titles`, { timeout: 180_000 }, () => {
  let admin: IUser;
  let friend: IUser;

  beforeAll(async () => {
    await clearDatabase();
    clearTestCookies();
    await seedConfiguredSettings();
    admin = await seedTestUser({ plexUserId: 'admin-1', plexUsername: 'admin', isAdmin: true });
    friend = await seedTestUser({
      plexUserId: 'friend-1',
      plexUsername: 'friend',
      isAdmin: false,
      serverToken: FRIEND_SERVER_TOKEN,
    });
  });

  beforeEach(() => {
    fakeLargePlex();
  });

  it('syncs on first load', async () => {
    await authenticateTestSession({ user: admin });
    expect((await loadItems()).items).toHaveLength(TITLES);
  });

  it('is served by items, facets, filter options, pool count and spin from the cache', async () => {
    expect((await loadItems()).items).toHaveLength(TITLES);
    expect((await getJson(genresGet, '/api/library/genres')).genres).toEqual(GENRES);
    expect((await getJson(filterOptionsGet, '/api/library/filter-options')).contentRatings).toEqual(RATINGS);
    expect(await poolCount()).toMatchObject({ totalItems: TITLES, matchingItems: TITLES });
    expect((await spin()).stats.totalMatches).toBe(TITLES);
  });

  it("serves a restricted Friend only their own view of it", async () => {
    await authenticateTestSession({ user: friend });
    const { items } = await loadItems();
    expect(items).toHaveLength(FRIEND_VIEW.length);
    expect(items.some((item) => item.contentRating === 'R')).toBe(false);
    expect((await getJson(filterOptionsGet, '/api/library/filter-options')).contentRatings).toEqual(['G', 'PG', 'PG-13']);
    expect(await poolCount()).toMatchObject({ totalItems: FRIEND_VIEW.length });
    expect((await spin()).stats.totalMatches).toBe(FRIEND_VIEW.length);

    await authenticateTestSession({ user: admin });
    expect(await poolCount()).toMatchObject({ totalItems: TITLES });
  });
});
