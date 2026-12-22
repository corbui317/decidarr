import { describe, it, expect, beforeEach } from 'vitest';
import { clearDatabase } from '../../helpers/mongo';
import {
  seedConfiguredSettings,
  authenticateTestSession,
  clearTestCookies,
  createJsonRequest,
} from '../../helpers/auth';
import { getOrCreateSettings } from '@/lib/models/Settings';
import { PUT } from '@/app/api/settings/route';

const put = (body: unknown) => PUT(createJsonRequest('http://localhost/api/settings', 'PUT', body) as never);

const integrations = [
  { name: 'tmdb', read: 'getDecryptedTmdbKey' },
  { name: 'tautulli', read: 'getDecryptedTautulliKey' },
  { name: 'overseerr', read: 'getDecryptedOverseerrKey' },
] as const;

describe('PUT /api/settings integration keys', () => {
  beforeEach(async () => {
    await clearDatabase();
    clearTestCookies();
    await seedConfiguredSettings();
    await authenticateTestSession();
  });

  describe.each(integrations)('$name', ({ name, read }) => {
    const storedKey = async () => (await getOrCreateSettings())[read]();

    it('keeps, replaces and clears the key', async () => {
      const first = await put({ [name]: { apiKey: 'first-key-abcdefgh' } });
      expect(first.status).toBe(200);
      const masked: string = (await first.json()).settings[name].keyMasked;

      await put({ [name]: {} });
      expect(await storedKey()).toBe('first-key-abcdefgh');
      await put({ [name]: { apiKey: masked } });
      expect(await storedKey()).toBe('first-key-abcdefgh');
      await put({ [name]: { apiKey: 'second-key-abcdefgh' } });
      expect(await storedKey()).toBe('second-key-abcdefgh');
      await put({ [name]: { apiKey: '' } });
      expect(await storedKey()).toBeFalsy();
    });
  });

  it.each([
    ['a refused URL', { tautulli: { url: 'http://169.254.169.254' } }],
    ['a refused Tautulli enable', { tautulli: { enabled: true } }],
  ])('saves nothing after %s, including what came earlier in the request', async (_, refused) => {
    await put({
      tmdb: { apiKey: 'old-tmdb-key-abcdefgh' },
      overseerr: { url: 'http://192.168.1.31:5055', apiKey: 'old-overseerr-key' },
    });

    const res = await put({
      tmdb: { apiKey: 'new-tmdb-key-abcdefgh' },
      syncFrequencyHours: 48,
      overseerr: { url: 'http://192.168.1.30:5055', apiKey: 'new-overseerr-key', filterEnabled: true },
      ...refused,
    });
    expect(res.status).toBe(400);

    const stored = await getOrCreateSettings();
    expect(stored.getDecryptedTmdbKey()).toBe('old-tmdb-key-abcdefgh');
    expect(stored.getDecryptedOverseerrKey()).toBe('old-overseerr-key');
    expect(stored.overseerrUrl).toBe('http://192.168.1.31:5055');
    expect(stored.overseerrFilterEnabled).toBeFalsy();
    expect(stored.syncFrequencyHours).not.toBe(48);
  });
});
