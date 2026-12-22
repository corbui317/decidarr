import { describe, it, expect, beforeEach, vi } from 'vitest';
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
import { POST as mobileLogout } from '@/app/api/mobile/auth/logout/route';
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

  it('a mobile refresh arriving while every Session is being ended gets no token', async () => {
    const user = await seedTestUser({ isAdmin: false });
    const mobile = await issueMobileSession(user, 'phone');
    let during: unknown;
    const distinct = MobileRefreshToken.distinct.bind(MobileRefreshToken);
    // The first thing revoking does is read the token families: rotate at exactly that moment.
    vi.spyOn(MobileRefreshToken, 'distinct').mockImplementationOnce((async (field: string, filter: object) => {
      during = await refreshMobileSession(mobile.refreshToken, 'phone').catch((error) => error);
      return distinct(field, filter);
    }) as never);

    user.isApproved = false;
    await endAllSessions(user);

    expect(during).toMatchObject({ code: 'UNAUTHORIZED' });
    // Approving the Friend again must not bring the old refresh token back.
    await User.updateOne({ _id: user._id }, { isApproved: true });
    await expect(refreshMobileSession(mobile.refreshToken, 'phone')).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('the mobile logout route ends the device Session when the Plex token no longer works', async () => {
    const user = await seedTestUser();
    const { accessToken } = await issueMobileSession(user, 'phone');
    await User.updateOne({ _id: user._id }, { $unset: { plexServerToken: 1 } });

    const response = await mobileLogout(
      new Request('http://localhost/api/mobile/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({}),
      })
    );

    expect(response.status).toBe(200);
    expect(await unrevoked()).toBe(0);
  });
});
