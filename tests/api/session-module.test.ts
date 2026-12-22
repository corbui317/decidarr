import { describe, it, expect, beforeEach } from 'vitest';
import { clearDatabase } from '../helpers/mongo';
import { seedConfiguredSettings, seedTestUser, authenticateTestSession, clearTestCookies } from '../helpers/auth';
import { getTestCookie } from '../helpers/cookies';
import {
  endAllSessions,
  endMobileSession,
  endSession,
  identifySession,
  issueMobileSession,
  issueSessionCookie,
  refreshMobileSession,
  refreshWebSession,
  resolveSession,
} from '@/lib/request/session';
import { User } from '@/lib/models/User';
import { MobileRefreshToken } from '@/lib/models/MobileRefreshToken';

const webRequest = () => new Request('http://localhost/api/auth/me');
const bearerRequest = (token: string) =>
  new Request('http://localhost/api/auth/me', { headers: { Authorization: `Bearer ${token}` } });
const unrevoked = () => MobileRefreshToken.countDocuments({ revokedAt: { $exists: false } });

describe('Session module', () => {
  beforeEach(async () => {
    await clearDatabase();
    clearTestCookies();
    await seedConfiguredSettings();
  });

  it('issues and resolves a Session for both adapters', async () => {
    const user = await seedTestUser();
    await issueSessionCookie(user);
    const { accessToken } = await issueMobileSession(user, 'phone');

    expect(await resolveSession(webRequest())).toMatchObject({ credential: 'cookie', plexUserId: user.plexUserId });
    expect(await resolveSession(bearerRequest(accessToken))).toMatchObject({
      credential: 'bearer',
      plexUserId: user.plexUserId,
    });
  });

  it('refreshes a web Session without moving the start of its lifetime', async () => {
    const signedInAt = Date.now() - 5 * 24 * 60 * 60 * 1000;
    const { user } = await authenticateTestSession({ signedInAt });

    await refreshWebSession(user);

    const payload = JSON.parse(Buffer.from(getTestCookie('decidarr_session')!.split('.')[1], 'base64url').toString());
    expect(payload.signedInAt).toBe(signedInAt);
  });

  it('rotates a mobile Session', async () => {
    const user = await seedTestUser();
    const first = await issueMobileSession(user, 'phone');

    const next = await refreshMobileSession(first.refreshToken, 'phone');

    expect(await resolveSession(bearerRequest(next.accessToken))).toMatchObject({ credential: 'bearer' });
    await expect(refreshMobileSession(first.refreshToken, 'phone')).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('ending the current web Session ends every access token but leaves refresh tokens', async () => {
    const user = await seedTestUser();
    const { accessToken } = await issueMobileSession(user, 'phone');
    await issueSessionCookie(user);

    await endSession(await identifySession(webRequest()));

    expect(getTestCookie('decidarr_session')).toBeUndefined();
    await expect(resolveSession(bearerRequest(accessToken))).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(await unrevoked()).toBe(1);
  });

  it('identifies who is signing out without a working Plex token', async () => {
    const { user } = await authenticateTestSession();
    await User.updateOne({ _id: user._id }, { $unset: { plexServerToken: 1 } });

    await expect(resolveSession(webRequest())).rejects.toMatchObject({ code: 'PLEX_SIGN_IN_REQUIRED' });
    expect(await identifySession(webRequest())).toMatchObject({ credential: 'cookie' });
  });

  it('finds nothing to end without a credential', async () => {
    expect(await identifySession(webRequest())).toBeNull();
  });

  it('ending a mobile Session ends only that device, even without a working Plex token', async () => {
    const user = await seedTestUser();
    const phone = await issueMobileSession(user, 'phone');
    await issueMobileSession(user, 'tablet');
    await User.updateOne({ _id: user._id }, { $unset: { plexServerToken: 1 } });

    await endMobileSession(bearerRequest(phone.accessToken));

    const left = await MobileRefreshToken.find({ revokedAt: { $exists: false } });
    expect(left.map((t) => t.deviceId)).toEqual(['tablet']);
  });

  it('ending every Session kills both adapters and every refresh token', async () => {
    const user = await seedTestUser({ isAdmin: false });
    const mobile = await issueMobileSession(user, 'phone');
    await issueSessionCookie(user);

    user.isApproved = false;
    await endAllSessions(user);

    await expect(resolveSession(webRequest())).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(resolveSession(bearerRequest(mobile.accessToken))).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(refreshMobileSession(mobile.refreshToken, 'phone')).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(await unrevoked()).toBe(0);
  });

  it('a mobile refresh racing with ending every Session leaves no usable token', async () => {
    const user = await seedTestUser({ isAdmin: false });
    const mobile = await issueMobileSession(user, 'phone');

    user.isApproved = false;
    const [refresh] = await Promise.allSettled([
      refreshMobileSession(mobile.refreshToken, 'phone'),
      endAllSessions(user),
    ]);

    if (refresh.status === 'fulfilled') {
      await expect(refreshMobileSession(refresh.value.refreshToken, 'phone')).rejects.toMatchObject({
        code: 'UNAUTHORIZED',
      });
    }
  });
});
