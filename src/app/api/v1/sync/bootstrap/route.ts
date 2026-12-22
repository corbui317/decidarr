import { syncBootstrapResponseSchema } from '@decidarr/api-contracts';
import { route } from '@/lib/request/route';
import { DomainError } from '@/lib/request/errors';
import { buildBootstrap, backfillSyncRevisions } from '@/lib/sync/service';

// Reads the session and database on every request; never prerender at build time.
export const dynamic = 'force-dynamic';

export const GET = route({ access: 'user', response: syncBootstrapResponseSchema }, async ({ session, reply }) => {
  if (session.credential !== 'bearer') {
    throw new DomainError('UNAUTHENTICATED');
  }

  await backfillSyncRevisions(session.userId);

  return reply(await buildBootstrap(session.userId));
});
