import { route } from '@/lib/request/route';
import { DomainError } from '@/lib/request/errors';
import { getChanges } from '@/lib/sync/service';
import { SYNC_SCHEMA_VERSION, syncChangesQuerySchema, syncChangesResponseSchema } from '@decidarr/api-contracts';

// Reads the session and database on every request; never prerender at build time.
export const dynamic = 'force-dynamic';

export const GET = route(
  { access: 'user', query: syncChangesQuerySchema, response: syncChangesResponseSchema },
  async ({ session, query, reply }) => {
    if (session.credential !== 'bearer') {
      throw new DomainError('UNAUTHENTICATED');
    }

    const cursor = query.cursor ?? null;
    const rawLimit = parseInt(query.limit ?? '100', 10);
    const limit = Math.max(1, Math.min(500, Number.isNaN(rawLimit) ? 100 : rawLimit));

    const { changes, nextCursor, hasMore } = await getChanges(session.userId, cursor, limit);

    return reply({
      schemaVersion: SYNC_SCHEMA_VERSION,
      changes,
      nextCursor,
      hasMore,
      serverTime: new Date().toISOString(),
    });
  }
);
