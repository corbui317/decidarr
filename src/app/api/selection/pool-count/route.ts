import { route } from '@/lib/request/route';
import { overseerrPoolWarning } from '@/lib/integration-settings';
import { getOrCreateSettings } from '@/lib/models/Settings';
import { loadPool } from '@/lib/selection/pool';
import { poolCountResultSchema, selectionRequestBodySchema } from '@decidarr/api-contracts';

export const POST = route(
  { access: 'user', body: selectionRequestBodySchema, response: poolCountResultSchema },
  async ({ session, body, reply }) => {
    const pool = await loadPool(session, body);
    const { breakdown, emptyReason } = pool.breakdown();

    const overseerrWarning = pool.problem ? null : overseerrPoolWarning(await getOrCreateSettings());

    return reply({
      totalItems: pool.totalItems,
      matchingItems: pool.count,
      filterBreakdown: breakdown,
      emptyReason,
      dataStats: pool.dataStats,
      overseerrWarning,
    });
  }
);
