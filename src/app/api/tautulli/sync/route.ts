import { tautulliSyncResponseSchema } from '@decidarr/api-contracts';
import { route } from '@/lib/request/route';
import { importTautulliHistory } from '@/lib/tautulli-import';

export const POST = route({ access: 'user', response: tautulliSyncResponseSchema }, async ({ session, reply }) =>
  reply({ success: true, ...(await importTautulliHistory(session)) })
);
