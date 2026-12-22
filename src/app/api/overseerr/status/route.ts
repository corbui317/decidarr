import { overseerrStatusResponseSchema } from '@decidarr/api-contracts';
import { route } from '@/lib/request/route';
import { getOrCreateSettings } from '@/lib/models/Settings';
import { overseerrConfig, overseerrStatusWarning } from '@/lib/integration-settings';
import { OverseerrService } from '@/lib/services/overseerr';
import { createLogger } from '@/lib/logger';

// Reads the session and database on every request; never prerender at build time.
export const dynamic = 'force-dynamic';

const logger = createLogger('API:OverseerrStatus');

export const GET = route({ access: 'user', response: overseerrStatusResponseSchema }, async ({ reply }) => {
  const settings = await getOrCreateSettings();
  const config = overseerrConfig(settings);

  if (!config.configured) {
    return reply({
      configured: false,
      reachable: null,
      filterEnabled: false,
      lastSyncAt: null,
      lastSyncOk: true,
      warning: null,
    });
  }

  let reachable = config.lastSyncOk;
  if (config.url && config.apiKey) {
    try {
      const service = new OverseerrService(config.url, config.apiKey);
      const test = await service.testConnection();
      reachable = test.success;
    } catch (err) {
      logger.warn('Overseerr connection test failed', { error: (err as Error).message });
      reachable = false;
    }
  }

  return reply({
    configured: true,
    reachable,
    filterEnabled: config.filterEnabled,
    lastSyncAt: config.lastSyncAt,
    lastSyncOk: config.lastSyncOk,
    warning: overseerrStatusWarning(settings, reachable),
  });
});
