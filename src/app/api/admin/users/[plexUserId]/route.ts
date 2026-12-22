import {
  adminUserApprovalBodySchema,
  adminUserApprovalParamsSchema,
  adminUserApprovalResponseSchema,
} from '@decidarr/api-contracts';
import { route } from '@/lib/request/route';
import { getOrCreateSettings } from '@/lib/models/Settings';
import { User } from '@/lib/models/User';
import { endAllSessions } from '@/lib/request/session';
import { createLogger } from '@/lib/logger';

const logger = createLogger('API:AdminUserToggle');

export const PUT = route(
  {
    access: 'admin',
    body: adminUserApprovalBodySchema,
    params: adminUserApprovalParamsSchema,
    response: adminUserApprovalResponseSchema,
  },
  async ({ body, params, reply }) => {
    const { plexUserId } = params;
    const { approved } = body;

    const settings = await getOrCreateSettings();
    const approvedIds = new Set(settings.approvedPlexUserIds || []);

    if (approved) {
      approvedIds.add(plexUserId);
    } else {
      approvedIds.delete(plexUserId);
    }

    settings.approvedPlexUserIds = Array.from(approvedIds);
    await settings.save();

    const user = await User.findOne({ plexUserId });
    if (user) {
      user.isApproved = approved;
      if (approved) {
        await user.save();
      } else {
        await endAllSessions(user);
      }
    }

    logger.info('User approval updated', { plexUserId, approved });
    return reply({ success: true, plexUserId, approved });
  }
);
