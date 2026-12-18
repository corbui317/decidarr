import { describe, it, expect, beforeEach, vi } from 'vitest';
import { clearDatabase } from '../../helpers/mongo';
import { clearTestCookies, getTestCookie } from '../../helpers/cookies';
import { seedConfiguredSettings, seedTestUser } from '../../helpers/auth';
import { getOrCreateSettings, Settings } from '@/lib/models/Settings';
import { User } from '@/lib/models/User';
import {
  fakeIntegrations,
  fakePlexTv,
  TEST_PLEX_SERVER,
  type FakeHandler,
  type FakePlexServer,
} from '../../helpers/fake-integrations';

import { signIn, toAuthUser, type SignInResult } from '@/lib/sign-in';

/** The signed-in User of a Sign-in that must have succeeded. */
function signedIn(result: SignInResult) {
  if (!result.ok) throw new Error(`Sign-in was refused: ${result.code}`);
  return result.user;
}

const ACCOUNT = { id: 'plex-user-1', username: 'plexuser', email: 'plex@example.com', thumb: 'thumb.jpg' };

function fakePlexTvWith(servers: FakePlexServer[]) {
  return fakeIntegrations(fakePlexTv({ account: ACCOUNT, servers }));
}

describe('signIn', () => {
  beforeEach(async () => {
    await clearDatabase();
    clearTestCookies();
    fakePlexTvWith([{ name: 'Home', clientIdentifier: 'machine-1', owned: true, uri: TEST_PLEX_SERVER }]);
  });

  it('completes first-run setup with an owned Plex server and makes the account the Admin', async () => {
    const result = await signIn('first-run-token', {
      setupTmdbApiKey: 'tmdb-test-key-abcdefgh',
    });

    expect(result).toMatchObject({ ok: true, setupClaimed: true });
    // The Plex server URL is an internal detail (spec #18 story 30); the User a reply is
    // built from, including a Friend's, must never carry it.
    expect(toAuthUser(signedIn(result))).toEqual({
      id: expect.any(String),
      username: 'plexuser',
      isAdmin: true,
      thumb: 'thumb.jpg',
    });
    // Sign-in issues no Session: each caller issues its own.
    expect(getTestCookie('decidarr_session')).toBeUndefined();

    const settings = await getOrCreateSettings();
    const user = await User.findOne({ plexUserId: 'plex-user-1' });
    expect(settings.setupComplete).toBe(true);
    expect(settings.plexServerUrl).toBe('http://192.168.1.10:32400');
    expect(settings.plexMachineId).toBe('machine-1');
    expect(settings.getDecryptedTmdbKey()).toBe('tmdb-test-key-abcdefgh');
    expect(String(settings.adminUserId)).toBe(String(user?._id));
    expect(user?.isAdmin).toBe(true);
    expect(user?.isApproved).toBe(true);
  });

  it('leaves no stale Admin flag when first-run setup fails because the owned server has no safe connection', async () => {
    fakePlexTvWith([
      { name: 'Home', clientIdentifier: 'machine-1', owned: true, uri: 'http://169.254.169.254:32400' },
    ]);

    const result = await signIn('first-run-token');

    expect(result).toEqual({ ok: false, code: 'SERVER_MISCONFIGURED' });

    const settings = await getOrCreateSettings();
    expect(settings.setupComplete).toBe(false);
    expect(settings.adminUserId).toBeUndefined();
    expect(await User.findOne({ plexUserId: 'plex-user-1' })).toBeNull();
  });

  it('rolls back the Admin flag when completing setup fails after the user was already saved as Admin', async () => {
    // Pre-create the settings document so signIn's own getOrCreateSettings() call
    // finds it rather than creating it, and the mocked rejection below only hits the later
    // save this test is reproducing.
    await getOrCreateSettings();
    const updateOne = Settings.updateOne.bind(Settings);
    const saveSpy = vi.spyOn(Settings, 'updateOne').mockImplementation(((filter: never, update: never) =>
      'setupComplete' in filter ? Promise.reject(new Error('simulated db failure')) : updateOne(filter, update)) as never);

    const result = await signIn('first-run-token');

    expect(result).toEqual({ ok: false, code: 'SERVER_MISCONFIGURED' });

    const settings = await getOrCreateSettings();
    expect(settings.setupComplete).toBe(false);
    expect(settings.adminUserId).toBeUndefined();

    const user = await User.findOne({ plexUserId: 'plex-user-1' });
    expect(user).not.toBeNull();
    expect(user?.isAdmin).toBe(false);
    expect(user?.isApproved).toBe(false);

    saveSpy.mockRestore();
  });

  it('makes only one of two concurrent first-run sign-ins the Admin', async () => {
    const accounts: Record<string, { account: typeof ACCOUNT; server: FakePlexServer }> = {
      'token-a': {
        account: { ...ACCOUNT, id: 'owner-a', username: 'ownera' },
        server: { clientIdentifier: 'machine-a', owned: true, uri: TEST_PLEX_SERVER },
      },
      'token-b': {
        account: { ...ACCOUNT, id: 'owner-b', username: 'ownerb' },
        server: { clientIdentifier: 'machine-b', owned: true, uri: TEST_PLEX_SERVER },
      },
    };
    // Both sign-ins have read the settings before either lists its servers.
    let listed = 0;
    let releaseListings: () => void = () => {};
    const bothListing = new Promise<void>((resolve) => (releaseListings = resolve));
    fakeIntegrations(async (request) => {
      const signIn = accounts[request.headers.get('X-Plex-Token') ?? ''];
      if (request.url.pathname === '/api/v2/resources') {
        if (++listed === 2) releaseListings();
        await bothListing;
      }
      return fakePlexTv({ account: signIn?.account, servers: signIn ? [signIn.server] : [] })(request);
    });

    const results = await Promise.all([signIn('token-a'), signIn('token-b')]);

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const admins = await User.find({ isAdmin: true });
    expect(admins).toHaveLength(1);
    const settings = await getOrCreateSettings();
    expect(String(settings.adminUserId)).toBe(String(admins[0]._id));
    expect(settings.plexMachineId).toBe(admins[0].plexUserId === 'owner-a' ? 'machine-a' : 'machine-b');
    expect(await User.countDocuments({ isApproved: true })).toBe(1);
    // The account that lost the race was refused and rolled back, not left as a stale Admin.
    const loser = results.find((r) => !r.ok);
    expect(loser).toEqual({ ok: false, code: 'SERVER_MISCONFIGURED' });
    expect(await User.findOne({ isAdmin: false, isApproved: false })).not.toBeNull();
  });

  it('lets two overlapping first-run sign-ins by the same account both succeed as the Admin', async () => {
    // A record left by an earlier attempt, so both sign-ins update the same user.
    await User.create({ plexUserId: ACCOUNT.id, plexUsername: ACCOUNT.username, isAdmin: false, isApproved: false });
    let listed = 0;
    let releaseListings: () => void = () => {};
    const bothListing = new Promise<void>((resolve) => (releaseListings = resolve));
    const plexTv = fakePlexTv({
      account: ACCOUNT,
      servers: [{ name: 'Home', clientIdentifier: 'machine-1', owned: true, uri: TEST_PLEX_SERVER }],
    });
    fakeIntegrations(async (request) => {
      if (request.url.pathname === '/api/v2/resources') {
        if (++listed === 2) releaseListings();
        await bothListing;
      }
      return plexTv(request);
    });

    const results = await Promise.all([signIn('first-poll'), signIn('second-poll')]);

    expect(results.map((r) => r.ok)).toEqual([true, true]);
    const user = await User.findOne({ plexUserId: ACCOUNT.id });
    expect(user).toMatchObject({ isAdmin: true, isApproved: true });
    expect(String((await getOrCreateSettings()).adminUserId)).toBe(String(user?._id));
  });

  it('keeps the Admin when the setup claim landed but reported an error', async () => {
    await getOrCreateSettings();
    const updateOne = Settings.updateOne.bind(Settings);
    const claimSpy = vi.spyOn(Settings, 'updateOne').mockImplementation((async (filter: never, update: never) => {
      const result = await updateOne(filter, update);
      if ('setupComplete' in filter) throw new Error('acknowledgement lost');
      return result;
    }) as never);

    const result = await signIn('first-run-token');
    claimSpy.mockRestore();

    expect(result).toMatchObject({ ok: true, setupClaimed: true });
    expect(await User.findOne({ plexUserId: ACCOUNT.id })).toMatchObject({ isAdmin: true, isApproved: true });
  });

  it('refuses first-run setup to an account that owns no Plex server', async () => {
    fakePlexTvWith([{ name: 'Shared', clientIdentifier: 'machine-1', owned: false, uri: TEST_PLEX_SERVER }]);

    const result = await signIn('first-run-token');

    expect(result).toEqual({ ok: false, code: 'NO_OWNED_SERVER' });
    expect((await getOrCreateSettings()).setupComplete).toBe(false);
    expect(await User.countDocuments({})).toBe(0);
  });

  it('signs the Admin back in on a configured install', async () => {
    await signIn('first-run-token');

    const result = await signIn('admin-token');

    expect(result).toMatchObject({ ok: true, setupClaimed: false });
    expect(signedIn(result)).toMatchObject({ plexUserId: 'plex-user-1', isAdmin: true, isApproved: true });
    expect(await User.countDocuments({})).toBe(1);
  });

  it('refuses an account whose Plex share of this install\'s server is gone', async () => {
    await seedConfiguredSettings();
    fakePlexTvWith([{ name: 'Other', clientIdentifier: 'machine-other', owned: false, uri: TEST_PLEX_SERVER }]);

    const result = await signIn('no-access-token');

    expect(result).toEqual({ ok: false, code: 'NO_SERVER_ACCESS' });
    expect(await User.countDocuments({})).toBe(0);
  });

  it('allows a configured, approved non-admin user to log in', async () => {
    await seedConfiguredSettings();
    const settings = await getOrCreateSettings();
    const admin = await seedTestUser({
      plexUserId: 'admin-user',
      plexUsername: 'admin',
      isAdmin: true,
      isApproved: true,
    });
    settings.adminUserId = admin._id;
    settings.approvedPlexUserIds = ['plex-user-1'];
    await settings.save();
    fakePlexTvWith([{ name: 'Shared Server', clientIdentifier: 'machine-1', owned: false, uri: TEST_PLEX_SERVER }]);

    const result = await signIn('approved-user-token');

    expect(result).toMatchObject({ ok: true, setupClaimed: false });
    expect(signedIn(result)).toMatchObject({ plexUsername: 'plexuser', isAdmin: false });

    const user = await User.findOne({ plexUserId: 'plex-user-1' });
    expect(user?.isAdmin).toBe(false);
    expect(user?.isApproved).toBe(true);
  });

  it("refuses a Friend when plex.tv gives no access token for this install's server", async () => {
    await seedConfiguredSettings();
    const settings = await getOrCreateSettings();
    settings.approvedPlexUserIds = ['plex-user-1'];
    await settings.save();
    const plexTv = fakePlexTv({
      account: ACCOUNT,
      servers: [{ clientIdentifier: 'machine-1', owned: false, uri: TEST_PLEX_SERVER }],
    });
    // A resource entry without an accessToken, as plex.tv lists a server whose share was revoked.
    fakeIntegrations(async (request) => {
      if (request.url.pathname !== '/api/v2/resources') return plexTv(request);
      const [server] = await (await plexTv(request)).json();
      return Response.json([{ ...server, accessToken: undefined }]);
    });

    const result = await signIn('friend-token');

    expect(result).toEqual({ ok: false, code: 'NO_SERVER_ACCESS' });
    expect(await User.findOne({ plexUserId: 'plex-user-1' })).toBeNull();
  });

  it('blocks configured users who have Plex access but are not approved', async () => {
    await seedConfiguredSettings();
    fakePlexTvWith([{ name: 'Shared Server', clientIdentifier: 'machine-1', owned: false, uri: TEST_PLEX_SERVER }]);

    const result = await signIn('unapproved-token');

    expect(result).toEqual({ ok: false, code: 'NOT_APPROVED' });
    // Decidarr keeps nothing about a Pending Friend.
    expect(await User.countDocuments({})).toBe(0);
  });

  it.each([
    ['answers 5xx', () => new Response('down', { status: 502 })],
    [
      'cannot be reached',
      () => {
        throw new Error('connect ECONNREFUSED');
      },
    ],
  ])('returns a service unavailable result when plex.tv %s during sign-in', async (_case, answer) => {
    fakeIntegrations(answer as FakeHandler);

    const result = await signIn('token');

    expect(result).toEqual({ ok: false, code: 'PLEX_UNAVAILABLE' });
  });

  it('returns a service unavailable result when plex.tv fails during server discovery', async () => {
    const plexTv = fakePlexTv({ account: ACCOUNT });
    fakeIntegrations((request) =>
      request.url.pathname === '/api/v2/resources' ? new Response('down', { status: 503 }) : plexTv(request)
    );

    const result = await signIn('token');

    expect(result).toEqual({ ok: false, code: 'PLEX_UNAVAILABLE' });
  });

  it('rejects sign-in when plex.tv answers with a redirect', async () => {
    fakeIntegrations(() => new Response(null, { status: 302, headers: { location: 'https://evil.example/' } }));

    const result = await signIn('token');

    expect(result).toEqual({ ok: false, code: 'AUTH_FAILED' });
  });
});
