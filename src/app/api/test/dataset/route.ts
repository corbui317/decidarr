import { z } from 'zod';
import { okResponseSchema } from '@decidarr/api-contracts';
import { route } from '@/lib/request/route';
import { errorReply } from '@/lib/request/reply';
import { invalidateAccessibleLibraryCache } from '@/lib/auth';
import { itemsFor } from '@/lib/library/store';
import { LibraryCache } from '@/lib/models/LibraryCache';
import { LibraryChunk } from '@/lib/models/LibraryChunk';
import { LibraryVisibility } from '@/lib/models/LibraryVisibility';
import { getOrCreateSettings } from '@/lib/models/Settings';
import { User } from '@/lib/models/User';
import { PlexService } from '@/lib/services/plex';
import { fetchPlexUser } from '@/lib/services/plex-oauth';
import { clearSpinHistory, recordSpin } from '@/lib/user-data';
import { E2E_DATASETS, E2E_DATASET_CONTROL_PATH, isE2eDatasetSwitchEnabled } from '@/lib/e2e-datasets';

const bodySchema = z.object({ dataset: z.enum(E2E_DATASETS) });

/** How long ago each seeded recent spin happened, newest first: every relative-time format the list shows. */
const SPUN_AGO_MS = [0, 3, 59, 5 * 60, 23 * 60, 2 * 24 * 60, 12 * 24 * 60, 45 * 24 * 60, 400 * 24 * 60, 3 * 365 * 24 * 60].map(
  (minutes) => minutes * 60_000
);
const SEEDED_SPINS = { demo: 2, worst: 10, empty: 0, one: 1, huge: 10 } as const;

/**
 * Dev-only: switch the E2E fake Plex to another named dataset (tests/e2e/fake-plex-datasets.ts)
 * for the signed-in user, so the dashboard can be viewed with worst-case, empty, single or huge
 * data. The dashboard's dev data toggle calls it. Answers 404 outside an E2E dev server, like
 * /api/test/reset; it needs a signed-in user instead of the reset secret, because the toggle
 * runs in the browser and only touches this user's own spin history and the library cache.
 *
 * Everything the dashboard then shows comes from the fake Plex through the app's own paths:
 * the account (username, avatar) is read from plex.tv again as at sign-in, the library cache
 * is dropped so the next read syncs the new listing, and the user's recent spins are replaced
 * with spins of the new library's first titles.
 */
export const POST = route(
  { access: 'user', body: bodySchema, response: okResponseSchema },
  async ({ session, body, reply }) => {
    if (!isE2eDatasetSwitchEnabled() || !process.env.PLEX_TV_URL) {
      return errorReply(404, { error: 'Not found' });
    }

    const control = await fetch(new URL(E2E_DATASET_CONTROL_PATH, process.env.PLEX_TV_URL), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ dataset: body.dataset }),
    });
    if (!control.ok) {
      return errorReply(502, { error: `The fake Plex refused the dataset (HTTP ${control.status})` });
    }

    const user = await User.findById(session.userId);
    const accountToken = user?.getAccountToken();
    if (user && accountToken) {
      const plexUser = await fetchPlexUser(accountToken);
      user.plexUsername = plexUser.username;
      user.plexEmail = plexUser.email;
      user.plexThumb = plexUser.thumb;
      await user.save();
    }

    invalidateAccessibleLibraryCache();
    await Promise.all([LibraryCache.deleteMany({}), LibraryChunk.deleteMany({}), LibraryVisibility.deleteMany({})]);

    const actor = { userId: session.userId, isAdmin: session.isAdmin };
    await clearSpinHistory(actor);
    const count = SEEDED_SPINS[body.dataset];
    if (count > 0) {
      const settings = await getOrCreateSettings();
      const machineId = settings.plexMachineId || null;
      const plex = new PlexService(session.plex.token, session.plex.serverUrl, machineId);
      const sections = await plex.getLibrarySections();
      const libraryIds = sections.filter((section) => section.type === 'movie').map((section) => section.id);
      const access = {
        userId: session.userId.toString(),
        plexToken: session.plex.token,
        plexServerUrl: session.plex.serverUrl,
        plexMachineId: machineId,
      };
      const { items } = await itemsFor(access, { libraryIds: libraryIds.slice(0, 1), mediaType: 'movie' });
      const now = Date.now();
      // Oldest first, so each spin is recorded in the order it happened.
      const spins = items.slice(0, count).map((item, index) => ({ item, spunAt: new Date(now - SPUN_AGO_MS[index]) }));
      for (const { item, spunAt } of spins.reverse()) {
        // A spin records the title, year and poster of the item's metadata, as /api/selection/random does.
        const details = await plex.getItemMetadata(item.plexId);
        await recordSpin(
          actor,
          {
            plexId: details.plexId,
            title: details.title,
            mediaType: 'movie',
            thumbPath: details.thumbPath,
            year: details.year,
            libraryIds: libraryIds.slice(0, 1),
            poolSizeAtSpin: items.length,
          },
          spunAt
        );
      }
    }

    return reply({ ok: true as const });
  }
);
