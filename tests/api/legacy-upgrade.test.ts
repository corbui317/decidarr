import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import mongoose from 'mongoose';
import { clearDatabase } from '../helpers/mongo';
import { clearTestCookies } from '../helpers/cookies';
import {
  seedLegacyInstall,
  seedSingleUserInstall,
  LEGACY_PLAINTEXT,
  LEGACY_ADMIN_PLEX_USER_ID,
  LEGACY_MACHINE_ID,
  SINGLE_USER_OWNER_ID,
  type StoredSettings,
} from '../helpers/legacy-install-seed';
import { WatchedItem } from '@/lib/models/WatchedItem';
import { SpinHistoryEntry } from '@/lib/models/SpinHistoryEntry';
import { SyncChange } from '@/lib/models/SyncChange';
import { defaultServerToken, FAKE_PLEX_ACCOUNT, fakeIntegrations, fakePlex, fakePlexTv } from '../helpers/fake-integrations';
import { connectDB, forgetConnectionForTests } from '@/lib/db';
import { resetMigrationStateForTests, runMigrations } from '@/lib/migrate';
import { getOrCreateSettings } from '@/lib/models/Settings';
import { User, userTokenLocation } from '@/lib/models/User';
import { getLegacyMasterKey, isCurrentCiphertext, encryptSecret } from '@/lib/secrets';
import { GET as statusGet } from '@/app/api/settings/status/route';
import { POST as restartPost } from '@/app/api/test/restart/route';
import { GET as settingsGet } from '@/app/api/settings/route';
import { GET as spinHistoryGet } from '@/app/api/spin-history/route';
import { GET as watchedGet } from '@/app/api/watched/route';
import { GET as preferencesGet } from '@/app/api/users/me/preferences/route';
import { createJsonRequest, seedConfiguredSettings, seedTestUser, signInOnWeb } from '../helpers/auth';

/** A real upgrade restarts the server: no cached connection, no migration run yet. */
function simulateRestart(): void {
  forgetConnectionForTests();
  resetMigrationStateForTests();
}

/** plex.tv signs the legacy admin in, and lists the legacy server as theirs. */
function fakeLegacyPlex() {
  return fakeIntegrations(fakePlex({ serverUri: 'http://192.168.1.10:32400', machineId: LEGACY_MACHINE_ID }));
}

describe('Upgrading a legacy install to DECIDARR_SECRET', () => {
  beforeEach(async () => {
    await clearDatabase();
    clearTestCookies();
    vi.stubEnv('NODE_ENV', 'development');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('migrates on the first request after restart, then serves status and login', async () => {
    // Before the upgrade: a running server without DECIDARR_SECRET, so the
    // master key is derived from MONGODB_URI.
    vi.stubEnv('DECIDARR_SECRET', '');
    await connectDB();
    const db = mongoose.connection.db!;
    await seedLegacyInstall(db, getLegacyMasterKey());

    // Upgrade: restart with DECIDARR_SECRET; the first request is the public status check.
    vi.stubEnv('DECIDARR_SECRET', 'upgrade-test-secret');
    simulateRestart();
    const { sent: exchange } = fakeLegacyPlex();

    const res = await statusGet(createJsonRequest('http://localhost/api/settings/status', 'GET'));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      setupComplete: true,
      hasPlexToken: true,
      hasPlexServer: true,
      hasTmdbKey: true,
    });

    const raw = await db.collection<StoredSettings>('settings').findOne({ _id: 'app-settings' });
    expect(raw!.plexToken).toBeUndefined();
    expect(isCurrentCiphertext(raw!.tmdbApiKey!)).toBe(true);

    const settings = await getOrCreateSettings();
    expect(settings.getDecryptedTmdbKey()).toBe(LEGACY_PLAINTEXT.tmdbApiKey);

    // The stored account token was exchanged once for the Admin's server token, and kept.
    expect(exchange.map(({ url, headers }) => [url.pathname, headers.get('X-Plex-Token')])).toEqual([
      ['/api/v2/resources', LEGACY_PLAINTEXT.plexToken],
    ]);
    const admin = await User.findById(settings.adminUserId!);
    expect(admin!.plexToken).toBeUndefined();
    expect(admin?.getAccountToken()).toBe(LEGACY_PLAINTEXT.plexToken);
    expect(admin?.getServerToken(LEGACY_MACHINE_ID)).toBe(defaultServerToken(LEGACY_MACHINE_ID));

    // The legacy admin signs in through Plex OAuth and keeps admin rights.
    const { sent } = fakeLegacyPlex();
    const login = await signInOnWeb('fresh-oauth-token');
    expect(login).toMatchObject({ ok: true, user: { isAdmin: true } });
    expect(sent.map(({ url, headers }) => [url.pathname, headers.get('X-Plex-Token')])).toEqual([
      ['/api/v2/user', 'fresh-oauth-token'],
      ['/api/v2/resources', 'fresh-oauth-token'],
    ]);
    expect(await User.countDocuments({ plexUserId: LEGACY_ADMIN_PLEX_USER_ID })).toBe(1);
  });
});

describe('Upgrading a single-user install', () => {
  beforeEach(async () => {
    await clearDatabase();
    clearTestCookies();
    vi.stubEnv('NODE_ENV', 'development');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('signs the owner of its Plex server in as the Admin, with their watched items, spin history and preferences', async () => {
    vi.stubEnv('DECIDARR_SECRET', '');
    await connectDB();
    await seedSingleUserInstall(mongoose.connection.db!, getLegacyMasterKey());

    vi.stubEnv('DECIDARR_SECRET', 'upgrade-test-secret');
    simulateRestart();
    fakeLegacyPlex();
    expect((await statusGet(createJsonRequest('http://localhost/api/settings/status', 'GET'))).status).toBe(200);

    // The owner of the install's Plex server signs in with Plex OAuth.
    fakeLegacyPlex();
    const login = await signInOnWeb('fresh-oauth-token');
    expect(login).toMatchObject({ ok: true, user: { isAdmin: true } });
    expect(await User.countDocuments()).toBe(1);
    const settings = await getOrCreateSettings();
    expect((await User.findById(settings.adminUserId))?.plexUserId).toBe(LEGACY_ADMIN_PLEX_USER_ID);

    const watched = await watchedGet(createJsonRequest('http://localhost/api/watched', 'GET'));
    expect(watched.status).toBe(200);
    expect((await watched.json()).items.map((item: { title: string }) => item.title)).toEqual(['Legacy Movie One']);

    const history = await spinHistoryGet(createJsonRequest('http://localhost/api/spin-history', 'GET'));
    expect(history.status).toBe(200);
    expect((await history.json()).items.map((item: { title: string }) => item.title)).toEqual(['Legacy Movie Two']);

    const prefs = await preferencesGet(createJsonRequest('http://localhost/api/users/me/preferences', 'GET'));
    expect(prefs.status).toBe(200);
    expect((await prefs.json()).spinHistory).toEqual({ enabled: true, retentionLimit: 25, storeFilterSnapshot: false });
  });

  /** A single-user install that never learned its machine id, whose Admin record is stored under a bare username. */
  async function seedBareUsernameAdmin() {
    vi.stubEnv('DECIDARR_SECRET', '');
    await connectDB();
    const db = mongoose.connection.db!;
    await seedSingleUserInstall(db, getLegacyMasterKey());
    await db.collection('settings').updateOne({ _id: 'app-settings' as never }, { $unset: { plexMachineId: 1 } });
    await db.collection('users').insertOne({
      plexUserId: FAKE_PLEX_ACCOUNT.username,
      plexUsername: FAKE_PLEX_ACCOUNT.username,
      isAdmin: true,
      isApproved: true,
      sessionVersion: 0,
      preferences: {},
    });
    vi.stubEnv('DECIDARR_SECRET', 'upgrade-test-secret');
    simulateRestart();
  }

  it('binds an Admin stored under a bare Plex username to the account that owns the server, keeping their data', async () => {
    await seedBareUsernameAdmin();
    fakeLegacyPlex();
    expect((await statusGet(createJsonRequest('http://localhost/api/settings/status', 'GET'))).status).toBe(200);
    expect((await User.findById((await getOrCreateSettings()).adminUserId))?.plexUserId).toBe(FAKE_PLEX_ACCOUNT.username);

    const login = await signInOnWeb('fresh-oauth-token');

    expect(login).toMatchObject({ ok: true, user: { isAdmin: true } });
    expect(await User.countDocuments()).toBe(1);
    const settings = await getOrCreateSettings();
    expect((await User.findById(settings.adminUserId))?.plexUserId).toBe(LEGACY_ADMIN_PLEX_USER_ID);
    expect(await WatchedItem.countDocuments({ userId: settings.adminUserId })).toBe(1);
  });

  it('finishes an upgrade that stopped after creating the Admin, on the next start', async () => {
    vi.stubEnv('DECIDARR_SECRET', '');
    await connectDB();
    const db = mongoose.connection.db!;
    await seedSingleUserInstall(db, getLegacyMasterKey());
    // What a crash leaves behind: the stand-in Admin exists, the settings do not point at it yet.
    await db.collection('users').insertOne({
      plexUserId: `migrated-${FAKE_PLEX_ACCOUNT.username}`,
      plexUsername: FAKE_PLEX_ACCOUNT.username,
      isAdmin: true,
      isApproved: true,
      sessionVersion: 0,
      preferences: {},
    });
    vi.stubEnv('DECIDARR_SECRET', 'upgrade-test-secret');
    simulateRestart();
    fakeLegacyPlex();

    await runMigrations();

    expect(await User.countDocuments()).toBe(1);
    const settings = await getOrCreateSettings();
    expect(settings.adminUserId).toBeDefined();
    expect(await WatchedItem.countDocuments({ userId: settings.adminUserId })).toBe(1);
  });

  it('finishes moving Legacy data when the upgrade stopped partway through it', async () => {
    vi.stubEnv('DECIDARR_SECRET', '');
    await connectDB();
    await seedSingleUserInstall(mongoose.connection.db!, getLegacyMasterKey());
    vi.stubEnv('DECIDARR_SECRET', 'upgrade-test-secret');
    simulateRestart();
    fakeLegacyPlex();
    vi.spyOn(SpinHistoryEntry, 'updateMany').mockRejectedValueOnce(new Error('crash'));
    await expect(runMigrations()).rejects.toThrow('crash');

    simulateRestart();
    await runMigrations();

    const settings = await getOrCreateSettings();
    expect(await SpinHistoryEntry.countDocuments({ userId: settings.adminUserId })).toBe(1);
  });

  it('never hands the upgraded Admin to an account the server is only shared with', async () => {
    vi.stubEnv('DECIDARR_SECRET', '');
    await connectDB();
    await seedSingleUserInstall(mongoose.connection.db!, getLegacyMasterKey());

    vi.stubEnv('DECIDARR_SECRET', 'upgrade-test-secret');
    simulateRestart();
    fakeLegacyPlex();
    expect((await statusGet(createJsonRequest('http://localhost/api/settings/status', 'GET'))).status).toBe(200);

    fakeIntegrations(
      fakePlexTv({
        account: { id: 'friend-1', username: 'friend', email: 'friend@example.com' },
        servers: [{ clientIdentifier: LEGACY_MACHINE_ID, owned: false, uri: 'http://192.168.1.10:32400' }],
      })
    );
    const login = await signInOnWeb('friend-oauth-token');
    expect(login).toMatchObject({ ok: false, code: 'NOT_APPROVED' });
    const admin = await User.findById((await getOrCreateSettings()).adminUserId);
    expect(admin?.plexUserId).toMatch(/^migrated-/);
  });

  it('drops an unreliably attributed Tautulli play for the owner a sign-in just bound, without waiting for a restart (issue #60)', async () => {
    vi.stubEnv('DECIDARR_SECRET', '');
    await connectDB();
    await seedSingleUserInstall(mongoose.connection.db!, getLegacyMasterKey());
    await WatchedItem.create({
      userId: new mongoose.Types.ObjectId(SINGLE_USER_OWNER_ID),
      plexId: 'tautulli-1',
      mediaType: 'movie',
      title: "Someone Else's Movie",
      watchedAt: new Date(),
      source: 'tautulli',
      plexUserId: 99999,
      plexUsername: 'someone-else',
      markedManually: false,
    });

    vi.stubEnv('DECIDARR_SECRET', 'upgrade-test-secret');
    simulateRestart();
    fakeLegacyPlex();
    expect((await statusGet(createJsonRequest('http://localhost/api/settings/status', 'GET'))).status).toBe(200);

    // The startup migration alone cannot tell this play is unreliable yet: the Admin's
    // Plex user id is still the migration placeholder, so it is left alone.
    const settings = await getOrCreateSettings();
    const beforeSignIn = await WatchedItem.findOne({ userId: settings.adminUserId, plexId: 'tautulli-1' });
    expect(beforeSignIn?.source).toBe('tautulli');

    // The owner of the install's Plex server signs in, binding their real Plex user id.
    fakeLegacyPlex();
    const login = await signInOnWeb('fresh-oauth-token');
    expect(login).toMatchObject({ ok: true, user: { isAdmin: true } });

    expect(await WatchedItem.findOne({ userId: settings.adminUserId, plexId: 'tautulli-1' })).toBeNull();
    const change = await SyncChange.findOne({ userId: settings.adminUserId, entityType: 'watched', entityId: 'tautulli-1' });
    expect(change?.operation).toBe('delete');
  });
});

function restartRequest(secret?: string): Request {
  return new Request('http://localhost/api/test/restart', {
    method: 'POST',
    headers: secret === undefined ? {} : { 'X-E2E-Reset-Secret': secret },
  });
}

describe('POST /api/test/restart', () => {
  beforeEach(async () => {
    await clearDatabase();
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('E2E_MOCK_PLEX', 'true');
    vi.stubEnv('E2E_TEST_RESET_SECRET', 'seed-secret');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns 404 in production even with the correct secret', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect((await restartPost(restartRequest('seed-secret'))).status).toBe(404);
  });

  it('returns 404 when E2E_MOCK_PLEX is not true', async () => {
    vi.stubEnv('E2E_MOCK_PLEX', 'false');
    expect((await restartPost(restartRequest('seed-secret'))).status).toBe(404);
  });

  it('returns 403 without the matching reset secret', async () => {
    expect((await restartPost(restartRequest())).status).toBe(403);
    expect((await restartPost(restartRequest('wrong'))).status).toBe(403);
  });

  it('boots a legacy install seeded on a running server through the migration', async () => {
    vi.stubEnv('DECIDARR_SECRET', 'upgrade-test-secret');
    await connectDB();
    await seedLegacyInstall(mongoose.connection.db!, getLegacyMasterKey());

    const res = await restartPost(restartRequest('seed-secret'));
    expect(res.status).toBe(200);

    const raw = await mongoose.connection.db!
      .collection<StoredSettings>('settings')
      .findOne({ _id: 'app-settings' });
    expect(isCurrentCiphertext(raw!.tmdbApiKey!)).toBe(true);
    expect((await getOrCreateSettings()).getDecryptedTmdbKey()).toBe(LEGACY_PLAINTEXT.tmdbApiKey);
  });
});

describe('Restarting with a different DECIDARR_SECRET', () => {
  beforeEach(async () => {
    await clearDatabase();
    clearTestCookies();
    vi.stubEnv('NODE_ENV', 'development');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps the status API up and lets the admin sign in again', async () => {
    // A configured install under secret A.
    vi.stubEnv('DECIDARR_SECRET', 'secret-a');
    simulateRestart();
    await connectDB();
    const settings = await getOrCreateSettings();
    const admin = new User({ plexUserId: LEGACY_ADMIN_PLEX_USER_ID, plexUsername: 'admin', isAdmin: true, isApproved: true });
    admin.setPlexTokens({ serverToken: 'admin-server-token', accountToken: 'admin-plex-token', machineId: 'machine-a' });
    await admin.save();
    settings.plexServerUrl = 'http://192.168.1.10:32400';
    settings.plexMachineId = 'machine-a';
    settings.tmdbApiKey = 'tmdb-key-a';
    settings.adminUserId = admin._id;
    settings.setupComplete = true;
    await settings.save();

    // The operator restarts with secret B.
    vi.stubEnv('DECIDARR_SECRET', 'secret-b');
    simulateRestart();

    const before = await statusGet(createJsonRequest('http://localhost/api/settings/status', 'GET'));
    expect(before.status).toBe(200);

    fakeIntegrations(fakePlex({ serverUri: 'http://192.168.1.10:32400', machineId: 'machine-a' }));
    const login = await signInOnWeb('fresh-oauth-token');
    expect(login).toMatchObject({ ok: true, user: { isAdmin: true } });

    const after = await statusGet(createJsonRequest('http://localhost/api/settings/status', 'GET'));
    expect(after.status).toBe(200);
    expect(await after.json()).toMatchObject({ setupComplete: true, hasPlexToken: true });
  });

  it('keeps every stored secret, reports what needs re-entering, and reads them again under the original secret', async () => {
    const secretA = 'secret-a-0123456789abcdef0123456789abcdef';
    const secretB = 'secret-b-0123456789abcdef0123456789abcdef';

    // A configured install under secret A: admin, a Friend, and three integration keys.
    vi.stubEnv('DECIDARR_SECRET', secretA);
    simulateRestart();
    await connectDB();
    const configured = await seedConfiguredSettings({ tmdbApiKey: 'tmdb-key-a' });
    configured.tautulliApiKey = 'tautulli-key-a';
    configured.overseerrApiKey = 'overseerr-key-a';
    await configured.save();
    const admin = await seedTestUser({ plexUserId: LEGACY_ADMIN_PLEX_USER_ID, plexUsername: 'admin' });
    await seedTestUser({ plexUserId: 'friend-1', plexUsername: 'friend', isAdmin: false });
    configured.adminUserId = admin._id;
    await configured.save();
    const before = await storedSecrets();

    // The operator restarts with a mistyped secret B.
    vi.stubEnv('DECIDARR_SECRET', secretB);
    simulateRestart();
    expect((await statusGet(createJsonRequest('http://localhost/api/settings/status', 'GET'))).status).toBe(200);
    expect(await storedSecrets()).toEqual(before);

    // The admin signs in again (which re-enters their own Plex token) and is shown the rest.
    fakeIntegrations(fakePlex({ serverUri: 'http://192.168.1.10:32400', machineId: 'machine-1' }));
    const login = await signInOnWeb('fresh-oauth-token');
    expect(login).toMatchObject({ ok: true, user: { isAdmin: true } });
    const res = await settingsGet(createJsonRequest('http://localhost/api/settings', 'GET'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.credentialsNeedingReentry).toEqual(
      expect.arrayContaining([
        'TMDB API key',
        'Tautulli API key',
        'Overseerr API key',
        'Plex sign-in for friend',
      ])
    );
    const afterSignIn = await storedSecrets();
    expect(afterSignIn.settings).toEqual(before.settings);
    expect(afterSignIn.users.find(([id]) => id === 'friend-1')).toEqual(
      before.users.find(([id]) => id === 'friend-1')
    );

    // Fixing the typo brings every untouched credential back.
    vi.stubEnv('DECIDARR_SECRET', secretA);
    simulateRestart();
    await connectDB();
    const restored = await getOrCreateSettings();
    expect(restored.getDecryptedTmdbKey()).toBe('tmdb-key-a');
    expect(restored.getDecryptedTautulliKey()).toBe('tautulli-key-a');
    expect(restored.getDecryptedOverseerrKey()).toBe('overseerr-key-a');
    expect(await readServerToken('friend-1')).toBe('test-plex-token-abcdefghijklmnop');
  });
});

describe('Restarting a legacy install with a changed MONGODB_URI', () => {
  const originalUri = process.env.MONGODB_URI!;

  /** A restart with different connection options reaches the same database. */
  async function restartWithUri(uri: string): Promise<void> {
    await mongoose.disconnect();
    vi.stubEnv('MONGODB_URI', uri);
    simulateRestart();
    await connectDB();
  }

  beforeEach(async () => {
    await clearDatabase();
    clearTestCookies();
    vi.stubEnv('NODE_ENV', 'development');
  });

  afterEach(async () => {
    if (process.env.MONGODB_URI !== originalUri) {
      await restartWithUri(originalUri);
    }
    vi.unstubAllEnvs();
  });

  it('keeps the legacy secrets and upgrades them once the original URI is back', async () => {
    vi.stubEnv('DECIDARR_SECRET', '');
    await connectDB();
    const db = mongoose.connection.db!;
    await seedLegacyInstall(db, getLegacyMasterKey());
    const before = await storedSecrets();

    // The legacy master key came from MONGODB_URI, so new connection options break it.
    vi.stubEnv('DECIDARR_SECRET', 'upgrade-test-secret-0123456789abcdef');
    await restartWithUri(`${originalUri}?appName=decidarr-changed`);
    expect((await statusGet(createJsonRequest('http://localhost/api/settings/status', 'GET'))).status).toBe(200);
    expect(await storedSecrets()).toEqual(before);

    fakeLegacyPlex();
    await restartWithUri(originalUri);
    expect((await statusGet(createJsonRequest('http://localhost/api/settings/status', 'GET'))).status).toBe(200);
    const settings = await getOrCreateSettings();
    expect(settings.getDecryptedTmdbKey()).toBe(LEGACY_PLAINTEXT.tmdbApiKey);
    const admin = await User.findOne({ plexUserId: LEGACY_ADMIN_PLEX_USER_ID });
    expect(admin?.getAccountToken()).toBe(LEGACY_PLAINTEXT.plexToken);
    expect(admin?.getServerToken(LEGACY_MACHINE_ID)).toBe(defaultServerToken(LEGACY_MACHINE_ID));
  });
});

describe('Migrating an install with no stored server id', () => {
  beforeEach(async () => {
    await clearDatabase();
    clearTestCookies();
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('DECIDARR_SECRET', 'upgrade-test-secret');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("resolves the server id from /identity without sending the Admin's account token", async () => {
    simulateRestart();
    await connectDB();

    const admin = new User({ plexUserId: LEGACY_ADMIN_PLEX_USER_ID, plexUsername: 'admin', isAdmin: true, isApproved: true });
    admin.plexToken = encryptSecret('admin-legacy-account-token', userTokenLocation(admin, 'plexToken'));
    await admin.save();

    const settings = await getOrCreateSettings();
    settings.plexServerUrl = 'http://192.168.1.10:32400';
    settings.plexUsername = 'admin';
    settings.adminUserId = admin._id;
    settings.setupComplete = true;
    await settings.save();

    const { sent } = fakeLegacyPlex();
    resetMigrationStateForTests();
    await runMigrations();

    const identityRequests = sent.filter((r) => r.url.pathname === '/identity');
    expect(identityRequests).toHaveLength(1);
    expect(identityRequests[0].headers.get('X-Plex-Token')).toBeNull();

    expect((await getOrCreateSettings()).plexMachineId).toBe(LEGACY_MACHINE_ID);
  });
});

async function readServerToken(plexUserId: string): Promise<string | null> {
  const { plexMachineId } = await getOrCreateSettings();
  return (await User.findOne({ plexUserId }))!.getServerToken(plexMachineId);
}

/** Raw stored ciphertext, read past the models so nothing decrypts or re-saves it. */
async function storedSecrets() {
  const db = mongoose.connection.db!;
  const settings = await db.collection<StoredSettings>('settings').findOne({ _id: 'app-settings' });
  const users = await db
    .collection('users')
    .find({}, { projection: { plexUserId: 1, plexToken: 1, plexServerToken: 1, plexAccountToken: 1 } })
    .sort({ plexUserId: 1 })
    .toArray();
  return {
    settings: Object.fromEntries(
      ['plexToken', 'tmdbApiKey', 'tautulliApiKey', 'overseerrApiKey'].map((f) => [f, settings?.[f]])
    ),
    users: users.map((u) => [u.plexUserId as string, u.plexToken, u.plexServerToken, u.plexAccountToken]),
  };
}
