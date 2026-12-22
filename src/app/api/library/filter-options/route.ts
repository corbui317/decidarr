import { libraryFilterOptionsResponseSchema, libraryIdsQuerySchema } from '@decidarr/api-contracts';
import { route } from '@/lib/request/route';
import { facets } from '@/lib/library/store';

// Reads the session and database on every request; never prerender at build time.
export const dynamic = 'force-dynamic';

export const GET = route(
  { access: 'user', query: libraryIdsQuerySchema, response: libraryFilterOptionsResponseSchema },
  async ({ session, query, reply }) => {
    const libraryIds = query.libraryIds?.split(',') ?? [];

    const { contentRatings, studios, ratingRange } = await facets(session, libraryIds);

    return reply({
      contentRatings,
      hasRatings: ratingRange !== null,
      ratingRange: ratingRange ?? { min: 0, max: 10 },
      studios,
    });
  }
);
