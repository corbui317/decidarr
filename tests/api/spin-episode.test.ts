import { describe, it, expect, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { clearDatabase } from '../helpers/mongo';
import {
  seedConfiguredSettings,
  authenticateTestSession,
  clearTestCookies,
  createJsonRequest,
} from '../helpers/auth';
import {
  fakeIntegrations,
  plexLibraryItems,
  plexMetadata,
  plexSections,
  routes,
  TEST_PLEX_SERVER,
} from '../helpers/fake-integrations';
import { POST as randomPost } from '@/app/api/selection/random/route';
import { GET as spinHistoryGet } from '@/app/api/spin-history/route';

/** "Pick an Episode": a Spin on a TV library answers with one episode of the picked show. */

const SPIN = { libraryIds: ['tv'], mediaType: 'show', tvSelectionMode: 'episode' };

function fakePlexServer(episodes: () => Response) {
  return fakeIntegrations(
    routes({
      [`${TEST_PLEX_SERVER}/library/sections`]: () => plexSections([{ id: 'tv', title: 'TV', type: 'show' }]),
      [`${TEST_PLEX_SERVER}/library/sections/tv/all`]: () =>
        plexLibraryItems([{ plexId: '10', title: 'Chernobyl', type: 'show' }]),
      [`${TEST_PLEX_SERVER}/library/metadata/10`]: () =>
        plexMetadata([{ ratingKey: '10', title: 'Chernobyl', type: 'show' }]),
      [`${TEST_PLEX_SERVER}/library/metadata/10/allLeaves`]: episodes,
    })
  );
}

const listing = () =>
  Response.json({
    MediaContainer: { Metadata: [{ ratingKey: '105', title: 'Open Wide, O Earth', parentIndex: 1, index: 3 }] },
  });

async function spin(body: unknown = SPIN) {
  const res = await randomPost(createJsonRequest('http://localhost/api/selection/random', 'POST', body) as never);
  return { status: res.status, body: await res.json() };
}

async function history() {
  const res = await spinHistoryGet(new NextRequest('http://localhost/api/spin-history?page=1&limit=20') as never);
  return (await res.json()).items;
}

const EPISODE = { seasonNumber: 1, episodeNumber: 3, title: 'Open Wide, O Earth' };

describe('Spin in "Pick an Episode" mode', () => {
  beforeEach(async () => {
    await clearDatabase();
    clearTestCookies();
    await seedConfiguredSettings();
    await authenticateTestSession();
  });

  it('answers with an episode of the picked show, linking to the episode, and records it', async () => {
    fakePlexServer(listing);

    const { status, body } = await spin();

    expect(status).toBe(200);
    expect(body.selection.title).toBe('Chernobyl');
    expect(body.episode).toEqual(EPISODE);
    expect(decodeURIComponent(body.playLinks.web)).toContain('/library/metadata/105');
    expect(body.stats.totalMatches).toBe(1);
    const [entry] = await history();
    expect(entry).toMatchObject({ plexId: '10', title: 'Chernobyl', episode: EPISODE });
  });

  it('falls back to the show when it has no episodes', async () => {
    fakePlexServer(() => Response.json({ MediaContainer: {} }));

    const { status, body } = await spin();

    expect(status).toBe(200);
    expect(body.episode).toBeUndefined();
    expect(decodeURIComponent(body.playLinks.web)).toContain('/library/metadata/10');
    expect((await history())[0].episode).toBeUndefined();
  });

  it('leaves "Pick a Show" alone', async () => {
    fakePlexServer(() => new Response('must not be asked', { status: 500 }));

    const { status, body } = await spin({ ...SPIN, tvSelectionMode: 'show' });

    expect(status).toBe(200);
    expect(body.episode).toBeUndefined();
  });

  it('asks for a new sign-in when Plex refuses the token while listing episodes', async () => {
    fakePlexServer(() => new Response('Unauthorized', { status: 401 }));

    const { status, body } = await spin();

    expect(status).toBe(401);
    expect(body.code).toBe('PLEX_SIGN_IN_REQUIRED');
    expect(await history()).toEqual([]);
  });

  it('fails like any other Plex failure of a Spin when the episodes cannot be listed', async () => {
    fakePlexServer(() => new Response('boom', { status: 500 }));

    expect((await spin()).status).toBe(500);
    expect(await history()).toEqual([]);
  });
});
