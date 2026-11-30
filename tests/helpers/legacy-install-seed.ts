/**
 * Seeds a pre-v3 install exactly as it sits on disk before the secret migration.
 * `seedLegacyInstall` writes a pre-DECIDARR_SECRET install: CryptoJS ciphertext
 * with no version prefix and the master key derived from MONGODB_URI.
 * `seedV2Install` writes an install that already ran with DECIDARR_SECRET:
 * "v2:" AES-256-GCM values with no AAD.
 *
 * Shared by the Vitest upgrade test and the E2E upgrade spec, so both
 * exercise the same legacy data.
 */
import CryptoJS from 'crypto-js';
import { createCipheriv, createHash, randomBytes } from 'crypto';
import { Types, type mongo } from 'mongoose';
import { FAKE_PLEX_ACCOUNT } from './fake-integrations';

export const LEGACY_PLAINTEXT = {
  plexToken: 'test-plex-token-legacy',
  tmdbApiKey: 'test-tmdb-key-legacy',
} as const;

/** The legacy admin signs in as the account the fake plex.tv returns. */
export const LEGACY_ADMIN_PLEX_USER_ID = FAKE_PLEX_ACCOUNT.id;
export const LEGACY_MACHINE_ID = 'legacy-machine-1';
export const LEGACY_LIBRARY_ID = '1';
/** The legacy install's cached movies, which its Plex server (the E2E fake) still lists. */
export const LEGACY_LIBRARY_ITEMS = [
  { plexId: 'movie-1', title: 'Legacy Movie One', year: 2020, thumbPath: '/library/metadata/1/thumb', type: 'movie' },
  { plexId: 'movie-2', title: 'Legacy Movie Two', year: 2021, thumbPath: '/library/metadata/2/thumb', type: 'movie' },
];

/** The settings document as stored, for tests that read it without the model. */
export interface StoredSettings {
  _id: string;
  /** Written only by installs from before v3. */
  jwtSecret?: string;
  /** Written only by installs from before v3; kept to upgrade their values. */
  encryptionKey?: string;
  plexToken?: string;
  tmdbApiKey?: string;
  [field: string]: unknown;
}

export interface LegacyInstallSeed {
  adminUserId: string;
}

type LegacyEncrypt = (plain: string, key: string) => string;

const cryptoJsEncrypt: LegacyEncrypt = (plain, key) => CryptoJS.AES.encrypt(plain, key).toString();

/** The "v2:<iv>:<tag>:<ciphertext>" format: AES-256-GCM keyed by SHA-256 of the key string. */
const v2Encrypt: LegacyEncrypt = (plain, key) => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', createHash('sha256').update(key).digest(), iv);
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `v2:${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${ciphertext.toString('base64')}`;
};

export function seedLegacyInstall(db: mongo.Db, legacyMasterKey: string): Promise<LegacyInstallSeed> {
  return seedInstall(db, legacyMasterKey, cryptoJsEncrypt);
}

export function seedV2Install(db: mongo.Db, decidarrSecret: string): Promise<LegacyInstallSeed> {
  const masterKey = CryptoJS.SHA256('decidarr-secret-' + decidarrSecret).toString().substring(0, 32);
  return seedInstall(db, masterKey, v2Encrypt);
}

/** Where a single-user install kept its own watched items, spin history and library caches. */
export const SINGLE_USER_OWNER_ID = '000000000000000000000001';

/**
 * Writes a single-user install from before Decidarr had users: no user documents, no
 * Admin, only the settings-level Plex token, and its data under the single-user owner id.
 */
export async function seedSingleUserInstall(db: mongo.Db, legacyMasterKey: string): Promise<void> {
  await seedInstall(db, legacyMasterKey, cryptoJsEncrypt);
  const owner = new Types.ObjectId(SINGLE_USER_OWNER_ID);
  const now = new Date();
  await Promise.all(['users', 'watcheditems', 'spinhistoryentries'].map((name) => db.collection(name).deleteMany({})));
  await db.collection('settings').updateOne(
    { _id: 'app-settings' as never },
    {
      $unset: { adminUserId: 1 },
      $set: { spinHistoryPreferences: { enabled: true, retentionLimit: 25, storeFilterSnapshot: false } },
    }
  );
  await db.collection('watcheditems').insertOne({
    userId: owner,
    plexId: 'movie-1',
    mediaType: 'movie',
    title: 'Legacy Movie One',
    watchedAt: now,
    markedManually: true,
    source: 'manual',
  });
  await db.collection('spinhistoryentries').insertOne({
    userId: owner,
    plexId: 'movie-2',
    title: 'Legacy Movie Two',
    mediaType: 'movie',
    libraryIds: [LEGACY_LIBRARY_ID],
    spunAt: now,
  });
}

async function seedInstall(
  db: mongo.Db,
  masterKey: string,
  legacyEncrypt: LegacyEncrypt
): Promise<LegacyInstallSeed> {
  const jwtSecret = `legacy-jwt-secret-${Date.now()}`;
  const encryptionKey = `legacy-encryption-key-${Date.now()}`;

  await Promise.all(
    ['settings', 'users', 'librarycaches'].map((name) => db.collection(name).deleteMany({}))
  );

  const now = new Date();
  const { insertedId: adminUserId } = await db.collection('users').insertOne({
    plexUserId: LEGACY_ADMIN_PLEX_USER_ID,
    plexUsername: FAKE_PLEX_ACCOUNT.username,
    plexToken: legacyEncrypt(LEGACY_PLAINTEXT.plexToken, encryptionKey),
    isAdmin: true,
    isApproved: true,
    sessionVersion: 0,
    preferences: {},
    createdAt: now,
    updatedAt: now,
  });

  await db.collection<StoredSettings>('settings').insertOne({
    _id: 'app-settings',
    jwtSecret: legacyEncrypt(jwtSecret, masterKey),
    encryptionKey: legacyEncrypt(encryptionKey, masterKey),
    plexToken: legacyEncrypt(LEGACY_PLAINTEXT.plexToken, encryptionKey),
    tmdbApiKey: legacyEncrypt(LEGACY_PLAINTEXT.tmdbApiKey, encryptionKey),
    plexServerUrl: 'http://192.168.1.10:32400',
    plexUsername: FAKE_PLEX_ACCOUNT.username,
    plexMachineId: LEGACY_MACHINE_ID,
    adminUserId,
    approvedPlexUserIds: [],
    tautulliEnabled: false,
    overseerrFilterEnabled: false,
    syncFrequencyHours: 24,
    setupComplete: true,
    createdAt: now,
    updatedAt: now,
  });

  await db.collection('librarycaches').insertOne({
    plexMachineId: LEGACY_MACHINE_ID,
    libraryId: LEGACY_LIBRARY_ID,
    libraryName: 'Movies',
    mediaType: 'movie',
    items: LEGACY_LIBRARY_ITEMS,
    lastSyncedAt: now,
    expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
    createdAt: now,
    updatedAt: now,
  });

  return { adminUserId: adminUserId.toString() };
}
