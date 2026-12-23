import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { clearDatabase } from '../helpers/mongo';
import { clearTestCookies, getTestCookie, setTestCookie } from '../helpers/cookies';
import { seedConfiguredSettings, seedTestUser } from '../helpers/auth';
import { getOrCreateSettings } from '@/lib/models/Settings';
import {
  fakeIntegrations,
  fakePlexTv,
  TEST_PLEX_SERVER,
  type FakeHandler,
  type SentRequest,
} from '../helpers/fake-integrations';

import { POST as oauthStartPost } from '@/app/api/auth/plex/start/route';
import { GET as oauthPollGet } from '@/app/api/auth/plex/poll/route';
import {
  OAUTH_PIN_CODE_COOKIE,
  OAUTH_PIN_COOKIE,
  OAUTH_STATE_COOKIE,
} from '@/lib/services/plex-oauth';

let sent: SentRequest[];
const pinPolls = () => sent.filter((r) => r.url.pathname.startsWith('/api/v2/pins/'));

function pollRequest(url: string): NextRequest {
  return new NextRequest(url);
}

describe('Plex OAuth API routes', () => {
  beforeEach(async () => {
    await clearDatabase();
    clearTestCookies();
    vi.clearAllMocks();
    ({ sent } = fakeIntegrations(fakePlexTv({ pin: { id: 123, code: 'pin-code' } })));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('POST /api/auth/plex/start sets state and pin cookies', async () => {
    await seedConfiguredSettings();

    const res = await oauthStartPost(new Request('http://localhost/api/auth/plex/start', { method: 'POST' }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({ pinId: 123, state: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(new URLSearchParams(body.authUrl.split('#?')[1]).get('code')).toBe('pin-code');
    expect(body.authUrl.startsWith('https://app.plex.tv/auth#?')).toBe(true);
    // The Plex sign-in prompt and the PIN both name this install's own client identifier.
    const { plexClientId } = await getOrCreateSettings();
    expect(plexClientId).toMatch(/^[0-9a-f-]{36}$/);
    expect(new URLSearchParams(body.authUrl.split('#?')[1]).get('clientID')).toBe(plexClientId);
    expect(sent.map(({ headers }) => headers.get('X-Plex-Client-Identifier'))).toEqual([plexClientId]);
    expect(getTestCookie(OAUTH_STATE_COOKIE)).toBe(body.state);
    expect(getTestCookie(OAUTH_PIN_COOKIE)).toBe('123');
    expect(getTestCookie(OAUTH_PIN_CODE_COOKIE)).toBe('pin-code');
  });

  it.each([
    ['answers 5xx', () => new Response('down', { status: 502 })],
    [
      'cannot be reached',
      () => {
        throw new Error('connect ECONNREFUSED');
      },
    ],
  ])('POST /api/auth/plex/start answers 503 when plex.tv %s', async (_case, answer) => {
    await seedConfiguredSettings();
    fakeIntegrations(answer as FakeHandler);

    const res = await oauthStartPost(new Request('http://localhost/api/auth/plex/start', { method: 'POST' }));

    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe(
      'Plex.tv is unavailable. Login is temporarily blocked. Please try again later.'
    );
    expect(getTestCookie(OAUTH_STATE_COOKIE)).toBeUndefined();
  });

  it('POST /api/auth/plex/start answers 503 PLEX_UNAVAILABLE when plex.tv is down', async () => {
    await seedConfiguredSettings();
    fakeIntegrations(() => new Response('down', { status: 502 }));

    const res = await oauthStartPost(new NextRequest('http://localhost/api/auth/plex/start', { method: 'POST' }));

    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe('PLEX_UNAVAILABLE');
  });

  it('POST /api/auth/plex/start requires setup secret when configured before setup', async () => {
    vi.stubEnv('DECIDARR_SETUP_SECRET', 'expected-setup-secret');

    const res = await oauthStartPost(new Request('http://localhost/api/auth/plex/start', { method: 'POST' }));
    const body = await res.json();

    expect(res.status).toBe(403);
    expect(body.code).toBe('SETUP_SECRET_MISSING');
    expect(getTestCookie(OAUTH_STATE_COOKIE)).toBeUndefined();
  });

  it('POST /api/auth/plex/start rejects a wrong setup secret before setup', async () => {
    vi.stubEnv('DECIDARR_SETUP_SECRET', 'expected-setup-secret');

    const res = await oauthStartPost(
      new Request('http://localhost/api/auth/plex/start', {
        method: 'POST',
        headers: { 'X-Decidarr-Setup-Secret': 'wrong-setup-secret-123' },
      })
    );

    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('INVALID_SETUP_SECRET');
    expect(getTestCookie(OAUTH_STATE_COOKIE)).toBeUndefined();
  });

  it('GET /api/auth/plex/poll rejects missing state', async () => {
    await seedConfiguredSettings();
    setTestCookie(OAUTH_PIN_COOKIE, '123');
    setTestCookie(OAUTH_PIN_CODE_COOKIE, 'pin-code');
    setTestCookie(OAUTH_STATE_COOKIE, 'state-abc');

    const res = await oauthPollGet(pollRequest('http://localhost/api/auth/plex/poll'));
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.code).toBe('INVALID_OAUTH_STATE');
    expect(getTestCookie(OAUTH_STATE_COOKIE)).toBeUndefined();
    expect(pinPolls()).toEqual([]);
  });

  it('GET /api/auth/plex/poll rejects invalid state', async () => {
    await seedConfiguredSettings();
    setTestCookie(OAUTH_PIN_COOKIE, '123');
    setTestCookie(OAUTH_PIN_CODE_COOKIE, 'pin-code');
    setTestCookie(OAUTH_STATE_COOKIE, 'state-abc');

    const res = await oauthPollGet(pollRequest('http://localhost/api/auth/plex/poll?state=wrong'));
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.code).toBe('INVALID_OAUTH_STATE');
    expect(getTestCookie(OAUTH_PIN_COOKIE)).toBeUndefined();
    expect(pinPolls()).toEqual([]);
  });

  it('GET /api/auth/plex/poll rejects pin values not bound to cookies', async () => {
    await seedConfiguredSettings();
    setTestCookie(OAUTH_PIN_COOKIE, '123');
    setTestCookie(OAUTH_PIN_CODE_COOKIE, 'pin-code');
    setTestCookie(OAUTH_STATE_COOKIE, 'state-abc');

    const res = await oauthPollGet(
      pollRequest('http://localhost/api/auth/plex/poll?state=state-abc&pinId=456')
    );
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.code).toBe('INVALID_OAUTH_PIN');
    expect(pinPolls()).toEqual([]);
  });

  it('GET /api/auth/plex/poll clears cookies and returns expired error for expired pins', async () => {
    await seedConfiguredSettings();
    setTestCookie(OAUTH_PIN_COOKIE, '123');
    setTestCookie(OAUTH_PIN_CODE_COOKIE, 'pin-code');
    setTestCookie(OAUTH_STATE_COOKIE, 'state-abc');
    const plexTv: FakeHandler = fakePlexTv();
    fakeIntegrations((request) =>
      request.url.pathname.startsWith('/api/v2/pins/') ? new Response('gone', { status: 404 }) : plexTv(request)
    );

    const res = await oauthPollGet(pollRequest('http://localhost/api/auth/plex/poll?state=state-abc'));
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.code).toBe('PLEX_PIN_EXPIRED');
    expect(getTestCookie(OAUTH_PIN_COOKIE)).toBeUndefined();
    expect(getTestCookie(OAUTH_PIN_CODE_COOKIE)).toBeUndefined();
    expect(getTestCookie(OAUTH_STATE_COOKIE)).toBeUndefined();
  });

  describe('GET /api/auth/plex/poll once Plex has authorized the pin', () => {
    const ACCOUNT = { id: 'plex-web-admin', username: 'webadmin', email: 'web@example.com' };

    function authorizedPin() {
      setTestCookie(OAUTH_PIN_COOKIE, '123');
      setTestCookie(OAUTH_PIN_CODE_COOKIE, 'pin-code');
      setTestCookie(OAUTH_STATE_COOKIE, 'state-abc');
    }

    function fakeAuthorizedPlexTv(servers: { owned: boolean }[]) {
      return fakeIntegrations(
        fakePlexTv({
          pin: { id: 123, code: 'pin-code' },
          authToken: 'plex-account-token',
          account: ACCOUNT,
          servers: servers.map(({ owned }) => ({ clientIdentifier: 'machine-1', owned, uri: TEST_PLEX_SERVER })),
        })
      );
    }

    it('sets the web session cookie for a successful sign-in', async () => {
      await seedConfiguredSettings();
      const admin = await seedTestUser({ plexUserId: ACCOUNT.id, plexUsername: ACCOUNT.username });
      const settings = await getOrCreateSettings();
      settings.adminUserId = admin._id;
      await settings.save();
      authorizedPin();
      fakeAuthorizedPlexTv([{ owned: true }]);

      const res = await oauthPollGet(pollRequest('http://localhost/api/auth/plex/poll?state=state-abc'));
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toMatchObject({ authorized: true, success: true, user: { id: String(admin._id), isAdmin: true } });
      expect(body.expiresAt).toBeGreaterThan(Date.now() + 6 * 24 * 60 * 60 * 1000);
      expect(getTestCookie('decidarr_session')).toBeTruthy();
      expect(getTestCookie(OAUTH_PIN_COOKIE)).toBeUndefined();
    });

    it('sets no session cookie and answers the failure code table when sign-in is refused', async () => {
      await seedConfiguredSettings();
      authorizedPin();
      fakeAuthorizedPlexTv([{ owned: false }]);

      const res = await oauthPollGet(pollRequest('http://localhost/api/auth/plex/poll?state=state-abc'));

      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: 'Authentication failed', code: 'NOT_APPROVED' });
      expect(getTestCookie('decidarr_session')).toBeUndefined();
    });

    it('answers 503 PLEX_UNAVAILABLE when plex.tv is down during sign-in', async () => {
      await seedConfiguredSettings();
      authorizedPin();
      const plexTv = fakePlexTv({ pin: { id: 123, code: 'pin-code' }, authToken: 'plex-account-token' });
      fakeIntegrations((request) =>
        request.url.pathname === '/api/v2/user' ? new Response('down', { status: 503 }) : plexTv(request)
      );

      const res = await oauthPollGet(pollRequest('http://localhost/api/auth/plex/poll?state=state-abc'));

      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({
        error: 'Plex.tv is unavailable. Login is temporarily blocked. Please try again later.',
        code: 'PLEX_UNAVAILABLE',
      });
      expect(getTestCookie('decidarr_session')).toBeUndefined();
    });
  });

  it('GET /api/auth/plex/poll also enforces configured setup secret before setup', async () => {
    vi.stubEnv('DECIDARR_SETUP_SECRET', 'expected-setup-secret');
    const settings = await getOrCreateSettings();
    expect(settings.setupComplete).toBe(false);

    const res = await oauthPollGet(pollRequest('http://localhost/api/auth/plex/poll?state=state-abc'));
    const body = await res.json();

    expect(res.status).toBe(403);
    expect(body.code).toBe('SETUP_SECRET_MISSING');
    expect(pinPolls()).toEqual([]);
  });
});
