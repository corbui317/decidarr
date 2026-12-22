import { mobileAuthLogoutRequestSchema, successResponseSchema } from '@decidarr/api-contracts';
import { route } from '@/lib/request/route';
import { errorReply } from '@/lib/request/reply';
import { endMobileSession } from '@/lib/request/session';
import { redactToken } from '@/lib/mobile-auth/tokens';
import { createLogger } from '@/lib/logger';

const logger = createLogger('API:MobileAuthLogout');

export const POST = route(
  { access: 'public', body: mobileAuthLogoutRequestSchema, response: successResponseSchema },
  async ({ request, body, reply }) => {
    try {
      const refreshToken = body.refreshToken?.trim() || undefined;

      const deviceId = await endMobileSession(request, refreshToken);

      logger.info('Mobile logout', {
        deviceId,
        refreshToken: redactToken(refreshToken),
      });

      return reply({ success: true });
    } catch (err) {
      logger.error('Mobile logout failed', { error: (err as Error).message });
      return errorReply(500, { error: 'Logout failed' });
    }
  }
);
