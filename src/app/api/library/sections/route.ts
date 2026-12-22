import { librarySectionsResponseSchema } from '@decidarr/api-contracts';
import { route } from '@/lib/request/route';
import { sectionsFor } from '@/lib/library/store';
import { createLogger } from '@/lib/logger';

// Reads the session and database on every request; never prerender at build time.
export const dynamic = 'force-dynamic';

const logger = createLogger('API:Sections');

export const GET = route({ access: 'user', response: librarySectionsResponseSchema }, async ({ session, reply }) => {
  const sections = await sectionsFor(session);

  logger.info('Fetched library sections', { count: sections.length, user: session.plexUserId });
  return reply({ sections: sections.map(({ id, title, type }) => ({ id, title, type })) });
});
