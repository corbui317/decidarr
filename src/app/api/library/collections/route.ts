import { libraryCollectionsResponseSchema, libraryIdsQuerySchema } from '@decidarr/api-contracts';
import { route } from '@/lib/request/route';
import { collectionsFor } from '@/lib/library/store';
import { createLogger } from '@/lib/logger';

// Reads the session and database on every request; never prerender at build time.
export const dynamic = 'force-dynamic';

const logger = createLogger('API:Collections');

export const GET = route(
  { access: 'user', query: libraryIdsQuerySchema, response: libraryCollectionsResponseSchema },
  async ({ session, query, reply }) => {
    const ids = query.libraryIds?.split(',').filter(Boolean) ?? [];
    const collections = await collectionsFor(session, ids);

    logger.debug('Fetched collections', { libraryCount: ids.length, collectionCount: collections.length });

    return reply({ collections });
  }
);
