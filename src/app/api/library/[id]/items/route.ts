import {
  libraryItemsParamsSchema,
  libraryItemsQuerySchema,
  libraryItemsResponseSchema,
} from '@decidarr/api-contracts';
import { route } from '@/lib/request/route';
import { DomainError } from '@/lib/request/errors';
import { itemsFor } from '@/lib/library/store';
import { sanitizeLibraryItemForClient } from '@/lib/plex-image';

export const GET = route(
  {
    access: 'user',
    params: libraryItemsParamsSchema,
    query: libraryItemsQuerySchema,
    response: libraryItemsResponseSchema,
  },
  async ({ session, params, query, reply }) => {
    const { id } = params;
    const forceRefresh = query.forceRefresh === 'true';

    const view = await itemsFor(session, { libraryIds: [id], refresh: forceRefresh });
    if (view.libraryIds.length === 0) {
      throw new DomainError('FORBIDDEN', 'Library not found or access denied');
    }

    return reply({
      items: view.items.map(sanitizeLibraryItemForClient),
      fromCache: view.fromCache,
      lastSyncedAt: view.lastSyncedAt,
    });
  }
);
