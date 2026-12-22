import { libraryGenresResponseSchema, libraryIdsQuerySchema } from '@decidarr/api-contracts';
import { route } from '@/lib/request/route';
import { facets } from '@/lib/library/store';

// Reads the session and database on every request; never prerender at build time.
export const dynamic = 'force-dynamic';

export const GET = route(
  { access: 'user', query: libraryIdsQuerySchema, response: libraryGenresResponseSchema },
  async ({ session, query, reply }) => {
    const ids = query.libraryIds
      ? query.libraryIds.split(',').filter((id) => /^[0-9a-zA-Z-]+$/.test(id.trim()))
      : [];

    if (ids.length === 0) {
      return reply({ genres: [] });
    }

    const { genres } = await facets(session, ids);

    return reply({ genres });
  }
);
