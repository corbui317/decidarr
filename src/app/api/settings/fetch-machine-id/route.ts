import { fetchMachineIdResponseSchema } from '@decidarr/api-contracts';
import { route } from '@/lib/request/route';
import { DomainError } from '@/lib/request/errors';
import { getOrCreateSettings } from '@/lib/models/Settings';
import { learnInstallIdentity } from '@/lib/plex-server-access';
import { createLogger } from '@/lib/logger';

const logger = createLogger('API:FetchMachineId');

// POST /api/settings/fetch-machine-id
// Fetches the machineId from the configured Plex server and stores it
export const POST = route({ access: 'admin', response: fetchMachineIdResponseSchema }, async ({ reply }) => {
  const settings = await getOrCreateSettings();

  if (settings.plexMachineId) {
    logger.debug('MachineId already stored', { machineId: settings.plexMachineId });
    return reply({ success: true, machineId: settings.plexMachineId, cached: true });
  }

  logger.info('Fetching machineId from Plex server');
  const machineId = await learnInstallIdentity(settings);
  if (!machineId) {
    throw new DomainError('INTEGRATION_UNAVAILABLE', 'Could not fetch machineId from Plex server');
  }

  logger.info('MachineId stored successfully', { machineId });
  return reply({ success: true, machineId, cached: false });
});
