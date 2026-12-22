import { messageResponseSchema } from '@decidarr/api-contracts';
import { route, assertSameOrigin } from '@/lib/request/route';
import { endSession, identifySession } from '@/lib/request/session';
import { forgetLibraryAccess } from '@/lib/library/store';

export const DELETE = route({ access: 'public', response: messageResponseSchema }, async ({ request, reply }) => {
  const identity = await identifySession(request);

  if (identity) {
    // A cookie is sent on cross-site requests too; logout changes server state, so it needs the
    // same same-origin proof any other cookie-authenticated write does, or a forged cross-site
    // request could force a victim's browser to log them out.
    if (identity.credential === 'cookie') {
      assertSameOrigin(request);
    }

    forgetLibraryAccess(String(identity.userId));
  }

  // A failure here must not be swallowed into a reported success: the Session would stay live.
  await endSession(identity);
  return reply({ message: 'Logged out successfully' });
});
