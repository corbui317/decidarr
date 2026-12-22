import { describe, it, expect, beforeEach } from 'vitest';
import { Types } from 'mongoose';
import { clearDatabase } from '../helpers/mongo';
import { seedConfiguredSettings, TEST_SERVER_TOKEN } from '../helpers/auth';
import {
  fakeIntegrations,
  plexLibraryItems,
  plexSections,
  TEST_PLEX_SERVER,
  type SentRequest,
} from '../helpers/fake-integrations';
import { collectionsFor, facets, forgetLibraryAccess, itemsFor, sectionsFor } from '@/lib/library/store';
import { getOrCreateSettings } from '@/lib/models/Settings';
import type { Session } from '@/lib/request/session';

const session = {
  userId: new Types.ObjectId(),
  plex: { serverUrl: TEST_PLEX_SERVER, token: TEST_SERVER_TOKEN },
} as Session;

/** What the library item store lets one Session see, at its own interface. */
describe('library access', () => {
  let sent: SentRequest[];
  const sectionRequests = () => sent.filter((r) => r.url.pathname === '/library/sections').length;

  beforeEach(async () => {
    await clearDatabase();
    await seedConfiguredSettings();
    forgetLibraryAccess();
    ({ sent } = fakeIntegrations(({ url }) => {
      if (url.pathname === '/library/sections') {
        return plexSections([
          { id: '1', title: 'Movies', type: 'movie' },
          { id: '2', title: 'Music', type: 'artist' },
        ]);
      }
      if (url.pathname === '/library/sections/1/all') {
        return plexLibraryItems([{ plexId: '10', title: 'Heat', year: 1995, genres: ['Crime'] }]);
      }
      if (url.pathname === '/library/sections/1/collections') return Response.json({ MediaContainer: {} });
      return new Response('not found', { status: 404 });
    }));
  });

  it('gives only the shared libraries of a mix of shared and unshared ids', async () => {
    const view = await itemsFor(session, { libraryIds: ['1', '2', '99', '1'] });

    expect(view.libraryIds).toEqual(['1']);
    expect(view.items.map((item) => item.title)).toEqual(['Heat']);
  });

  it('gives nothing for an empty id list, from every read', async () => {
    await itemsFor(session, { libraryIds: ['1'] });

    expect(await itemsFor(session, { libraryIds: [] })).toMatchObject({ libraryIds: [], items: [] });
    expect(await facets(session, [])).toMatchObject({ genres: [], years: null, studios: [] });
    expect(await collectionsFor(session, [])).toEqual([]);
  });

  it('asks Plex for sections once within the minute, until access is forgotten', async () => {
    await itemsFor(session, { libraryIds: ['1'] });
    await facets(session, ['1']);
    await collectionsFor(session, ['1']);
    expect(sectionRequests()).toBe(1);

    forgetLibraryAccess(session.userId.toString());
    await itemsFor(session, { libraryIds: ['1'] });
    expect(sectionRequests()).toBe(2);
  });

  it('lists the libraries as Plex has them now, and reads go by that answer', async () => {
    expect((await sectionsFor(session)).map((section) => section.id)).toEqual(['1']);
    await sectionsFor(session);
    await itemsFor(session, { libraryIds: ['1'] });

    expect(sectionRequests()).toBe(2);
  });

  it('keeps a separate answer for each Plex server', async () => {
    await collectionsFor(session, ['1']);
    const settings = await getOrCreateSettings();
    settings.plexMachineId = 'another-machine';
    await settings.save();

    await collectionsFor(session, ['1']);

    expect(sectionRequests()).toBe(2);
  });
});
