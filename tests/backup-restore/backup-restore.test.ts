/**
 * Runs the real scripts/backup.sh and scripts/restore.sh against throwaway Docker
 * containers, using the repository's own real docker-compose.yml files (origin/main's
 * for the old install, this branch's for the fresh one; the only override is what CI
 * needs: publishing mongo's port to the host, and pinning the fresh install's app to an
 * already-built image instead of building one per install dir), through a fresh
 * install's setup and the app's own startup migration. Needs Docker. Run with
 * `npm run test:backup-restore`.
 */
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { execSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import {
  seedSingleUserInstall,
  seedV2Install,
  SINGLE_USER_OWNER_ID,
  LEGACY_PLAINTEXT,
} from '../helpers/legacy-install-seed';
import { legacyMasterKeyFor } from '@/lib/secrets';
import { findCredentialsNeedingReentry } from '@/lib/migrate';
import { Settings } from '@/lib/models/Settings';
import { User } from '@/lib/models/User';
import { WatchedItem } from '@/lib/models/WatchedItem';
import { SpinHistoryEntry } from '@/lib/models/SpinHistoryEntry';

const repoRoot = path.resolve(__dirname, '../..');
const backupScript = path.join(repoRoot, 'scripts/backup.sh');
const restoreScript = path.join(repoRoot, 'scripts/restore.sh');

const MONGODB_URI_IN_COMPOSE = 'mongodb://mongo:27017/decidarr';
const OLD_SECRET = 'old-install-secret-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const FRESH_SECRET = 'fresh-install-secret-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const IMAGE_TAG = `decidarr-backup-restore-test:${randomUUID().slice(0, 8)}`;

function sh(cmd: string, args: string[], opts: { cwd?: string; input?: Buffer; allowFailure?: boolean } = {}) {
  const result = spawnSync(cmd, args, { cwd: opts.cwd, input: opts.input, encoding: 'utf8' });
  if (!opts.allowFailure && result.status !== 0) {
    throw new Error(
      `${cmd} ${args.join(' ')} failed (${result.status}):\n${result.stdout}\n${result.stderr}`
    );
  }
  return result;
}

/** mongod can take a moment to accept connections after its container starts. */
function waitForMongo(composeDir: string): void {
  for (let attempt = 0; attempt < 20; attempt++) {
    const cid = sh('docker', ['compose', '--project-directory', composeDir, 'ps', '-q', 'mongo']).stdout.trim();
    const result = sh('docker', ['exec', cid, 'mongosh', '--quiet', '--eval', '1'], { allowFailure: true });
    if (result.status === 0) return;
    spawnSync('sleep', ['0.5']);
  }
  throw new Error(`mongod in ${composeDir} never became reachable`);
}

async function withMongo<T>(uri: string, fn: () => Promise<T>): Promise<T> {
  await mongoose.connect(uri);
  try {
    return await fn();
  } finally {
    await mongoose.disconnect();
  }
}

/**
 * A throwaway install directory using the repository's own, real docker-compose.yml
 * (`kind: 'old'` reads it from origin/main; `kind: 'fresh'` reads this branch's own
 * file), plus a docker-compose.override.yml with only what this test needs: mongo's
 * port published to the host, and (fresh only) the app pinned to a pre-built image so
 * compose never needs to build inside the throwaway directory.
 */
function createInstall(kind: 'old' | 'fresh', label: string, extraEnv: Record<string, string>) {
  const dir = mkdtempSync(path.join(tmpdir(), `decidarr-${label}-`));

  const composeYaml = kind === 'old'
    ? execSync('git show origin/main:docker-compose.yml', { cwd: repoRoot, encoding: 'utf8' })
    : readFileSync(path.join(repoRoot, 'docker-compose.yml'), 'utf8');
  writeFileSync(path.join(dir, 'docker-compose.yml'), composeYaml);

  const envExample = kind === 'old'
    ? execSync('git show origin/main:.env.example', { cwd: repoRoot, encoding: 'utf8' })
    : readFileSync(path.join(repoRoot, '.env.example'), 'utf8');
  writeFileSync(
    path.join(dir, '.env'),
    envExample + '\n' + Object.entries(extraEnv).map(([k, v]) => `${k}=${v}`).join('\n') + '\n'
  );

  writeFileSync(
    path.join(dir, 'docker-compose.override.yml'),
    kind === 'fresh'
      ? `services:\n  decidarr:\n    image: ${IMAGE_TAG}\n  mongo:\n    ports:\n      - "27017"\n`
      : `services:\n  mongo:\n    ports:\n      - "27017"\n`
  );

  const compose = (args: string[], opts: { allowFailure?: boolean } = {}) =>
    sh('docker', ['compose', '--project-directory', dir, ...args], opts);

  function hostPort(service: string, containerPort: number): string {
    const result = compose(['port', service, String(containerPort)]);
    return result.stdout.trim().split(':').pop()!;
  }

  function down() {
    compose(['down', '-v', '--timeout', '5'], { allowFailure: true });
    rmSync(dir, { recursive: true, force: true });
  }

  /**
   * Removes the containers (freeing their fixed names: docker-compose.yml hardcodes
   * them, so two real installs can never be up at once) but keeps the volume, exactly
   * like the documented `docker compose down` in step 2 of docs/backup-restore.md.
   */
  function stopContainers() {
    compose(['down', '--timeout', '5'], { allowFailure: true });
  }

  return { dir, compose, hostPort, down, stopContainers };
}

/**
 * A plain throwaway mongo, with no fixed container name, for checks that only need
 * *some* running mongo behind *some* install directory (backup.sh's empty-dump
 * detection) rather than the repository's real, fixed-name compose files.
 */
function createPlainMongo(label: string, env: Record<string, string>) {
  const dir = mkdtempSync(path.join(tmpdir(), `decidarr-${label}-`));
  writeFileSync(
    path.join(dir, 'docker-compose.yml'),
    'services:\n  mongo:\n    image: mongo:7\n    ports:\n      - "27017"\n    volumes:\n      - mongo-data:/data/db\nvolumes:\n  mongo-data:\n'
  );
  writeFileSync(path.join(dir, '.env'), Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\n') + '\n');

  const compose = (args: string[], opts: { allowFailure?: boolean } = {}) =>
    sh('docker', ['compose', '--project-directory', dir, ...args], opts);
  compose(['up', '-d', 'mongo']);

  function hostPort(service: string, containerPort: number): string {
    const result = compose(['port', service, String(containerPort)]);
    return result.stdout.trim().split(':').pop()!;
  }

  function down() {
    compose(['down', '-v', '--timeout', '5'], { allowFailure: true });
    rmSync(dir, { recursive: true, force: true });
  }

  return { dir, hostPort, down };
}

/**
 * A fresh install whose "decidarr" service is a trivial Node HTTP server, not the real
 * app: it always answers 200 on /api/settings/status, and additionally logs the exact
 * "Migration error during connection" line the real app would log, but only while a
 * marker file exists in its `control-data` named volume. That volume (not a host bind
 * mount, so it needs no host path Docker Desktop/colima shares into the VM) survives
 * `--force-recreate`, letting a test flip the container's logged behavior between
 * restore.sh runs without touching .env at all.
 *
 * Used where a test needs restore.sh to fully complete (app answers, logs checked)
 * without needing the real app image or a real migration bug.
 */
function createFakeAppInstall(label: string, env: Record<string, string>) {
  const dir = mkdtempSync(path.join(tmpdir(), `decidarr-${label}-`));
  const serverScript =
    "if(require('fs').existsSync('/control/fail'))" +
    "console.error('[ERROR] [DB] Migration error during connection {}');" +
    "require('http').createServer((q,r)=>{r.writeHead(200);r.end('ok')}).listen(3000)";
  writeFileSync(
    path.join(dir, 'docker-compose.yml'),
    [
      'services:',
      '  decidarr:',
      '    image: node:24-alpine',
      `    command: ["node", "-e", "${serverScript}"]`,
      '    volumes:',
      '      - control-data:/control',
      '    depends_on: [mongo]',
      '  mongo:',
      '    image: mongo:7',
      '    ports:',
      '      - "27017"',
      '    volumes:',
      '      - mongo-data:/data/db',
      'volumes:',
      '  mongo-data:',
      '  control-data:',
      '',
    ].join('\n')
  );
  writeFileSync(path.join(dir, '.env'), Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\n') + '\n');

  const compose = (args: string[], opts: { allowFailure?: boolean } = {}) =>
    sh('docker', ['compose', '--project-directory', dir, ...args], opts);

  function hostPort(service: string, containerPort: number): string {
    const result = compose(['port', service, String(containerPort)]);
    return result.stdout.trim().split(':').pop()!;
  }

  function controlVolumeName(): string {
    const cid = compose(['ps', '-q', 'decidarr']).stdout.trim();
    return sh('docker', [
      'inspect',
      cid,
      '--format',
      '{{ range .Mounts }}{{ if eq .Destination "/control" }}{{ .Name }}{{ end }}{{ end }}',
    ]).stdout.trim();
  }

  function setFailMigration(fail: boolean): void {
    const volume = controlVolumeName();
    sh('docker', [
      'run', '--rm', '-v', `${volume}:/control`, 'node:24-alpine',
      'sh', '-c', fail ? 'touch /control/fail' : 'rm -f /control/fail',
    ]);
  }

  function down() {
    compose(['down', '-v', '--timeout', '5'], { allowFailure: true });
    rmSync(dir, { recursive: true, force: true });
  }

  return { dir, compose, hostPort, setFailMigration, down };
}

/** A minimal, valid backup.sh backup: just enough data for restore.sh to accept it. */
function createMinimalBackup(label: string, secret: string) {
  const source = createPlainMongo(`${label}-source`, { DECIDARR_SECRET: secret });
  try {
    waitForMongo(source.dir);
    const cid = sh('docker', ['compose', '--project-directory', source.dir, 'ps', '-q', 'mongo']).stdout.trim();
    sh('docker', [
      'exec',
      cid,
      'mongosh',
      'decidarr',
      '--quiet',
      '--eval',
      'db.settings.insertOne({_id: "app-settings", setupComplete: true})',
    ]);
    const backupDir = path.join(mkdtempSync(path.join(tmpdir(), `decidarr-${label}-backup-`)), 'backup');
    sh('bash', [backupScript, source.dir, backupDir]);
    return backupDir;
  } finally {
    source.down();
  }
}

describe('backup and restore', () => {
  beforeAll(() => {
    // Built once, from the repository's real Dockerfile/docker-compose.yml, and pinned
    // by tag into every throwaway fresh install below, so no install directory needs
    // its own build context.
    const buildOverride = path.join(mkdtempSync(path.join(tmpdir(), 'decidarr-build-')), 'override.yml');
    writeFileSync(buildOverride, `services:\n  decidarr:\n    image: ${IMAGE_TAG}\n`);
    sh('docker', [
      'compose',
      '-f', path.join(repoRoot, 'docker-compose.yml'),
      '-f', buildOverride,
      '-p', `decidarr-build-${randomUUID().slice(0, 8)}`,
      'build',
      'decidarr',
    ], { cwd: repoRoot });
  }, 600000);

  afterAll(() => {
    sh('docker', ['rmi', '-f', IMAGE_TAG], { allowFailure: true });
  });

  describe('a true single-user install (origin/main-shaped data, no Admin yet)', () => {
    let oldInstall: ReturnType<typeof createInstall>;
    let freshInstall: ReturnType<typeof createInstall>;
    let backupDir: string;

    beforeAll(async () => {
      oldInstall = createInstall('old', 'single-user-old', { DECIDARR_SECRET: OLD_SECRET });
      oldInstall.compose(['up', '-d', 'mongo']);
      const oldPort = oldInstall.hostPort('mongo', 27017);

      // seedSingleUserInstall writes exactly what origin/main's codebase itself writes
      // for a pre-user-system install: no users collection, a settings-level Plex token
      // and TMDB key under CryptoJS encryption, and watched/spin history owned by the
      // single-user placeholder id.
      await withMongo(`mongodb://127.0.0.1:${oldPort}/decidarr`, async () => {
        await seedSingleUserInstall(mongoose.connection.db!, legacyMasterKeyFor(MONGODB_URI_IN_COMPOSE));
      });

      backupDir = path.join(mkdtempSync(path.join(tmpdir(), 'decidarr-backup-')), 'backup');
    }, 120000);

    afterAll(() => {
      oldInstall?.down();
      freshInstall?.down();
      if (backupDir) rmSync(path.dirname(backupDir), { recursive: true, force: true });
    });

    test('backup.sh backs up the database and configuration', () => {
      const result = sh('bash', [backupScript, oldInstall.dir, backupDir]);
      expect(result.status).toBe(0);

      const archive = path.join(backupDir, 'mongo.archive.gz');
      const envFile = path.join(backupDir, '.env');
      expect(existsSync(archive)).toBe(true);
      expect(existsSync(envFile)).toBe(true);
      expect(existsSync(path.join(backupDir, 'mongo-volume.id'))).toBe(true);
      expect(statSync(archive).size).toBeGreaterThan(100);
      expect(statSync(backupDir).mode & 0o777).toBe(0o700);
      expect(statSync(archive).mode & 0o777).toBe(0o600);
      expect(statSync(envFile).mode & 0o777).toBe(0o600);
      expect(readFileSync(envFile, 'utf8')).toContain(OLD_SECRET);
    });

    test('backup.sh never overwrites an earlier backup', () => {
      const before = statSync(path.join(backupDir, 'mongo.archive.gz')).mtimeMs;
      const result = sh('bash', [backupScript, oldInstall.dir, backupDir], { allowFailure: true });
      expect(result.status).not.toBe(0);
      expect(result.stderr + result.stdout).toMatch(/already exists/);
      expect(statSync(path.join(backupDir, 'mongo.archive.gz')).mtimeMs).toBe(before);
    });

    test('backup.sh fails clearly on an empty dump instead of reporting success', () => {
      // A plain mongo, not the real fixed-name compose file: this check does not need
      // install-directory fidelity, and oldInstall (same fixed container names) is
      // still up for the next test.
      const empty = createPlainMongo('single-user-empty', { DECIDARR_SECRET: OLD_SECRET });
      try {
        const target = path.join(mkdtempSync(path.join(tmpdir(), 'decidarr-empty-')), 'backup');
        const result = sh('bash', [backupScript, empty.dir, target], { allowFailure: true });
        expect(result.status).not.toBe(0);
        expect(existsSync(target)).toBe(false);
      } finally {
        empty.down();
      }
    }, 60000);

    test("restore.sh refuses when the target's volume is the backup's own source", () => {
      // oldInstall is still running its backup's own source volume at this point; this
      // checks the refusal fires when we point restore.sh at it instead of a fresh install.
      const result = sh('bash', [restoreScript, backupDir, oldInstall.dir, '--yes'], { allowFailure: true });
      expect(result.status).not.toBe(0);
      expect(result.stderr + result.stdout).toMatch(/SAME volume/);
    });

    test('setting up a fresh install, with data the restore must fully replace', async () => {
      // docker-compose.yml fixes container names, so the old install's containers must
      // be removed (not merely stopped) before the fresh one's can use those names -
      // exactly the documented order in docs/backup-restore.md. Its volume (and so the
      // backup it came from) is untouched: only `down`, never `down -v`.
      oldInstall.stopContainers();

      freshInstall = createInstall('fresh', 'single-user-fresh', { DECIDARR_SECRET: FRESH_SECRET, PORT: '0' });
      freshInstall.compose(['up', '-d']);

      const appPort = freshInstall.hostPort('decidarr', 3000);
      const deadline = Date.now() + 30000;
      let ok = false;
      while (Date.now() < deadline) {
        const res = spawnSync('curl', ['-sf', `http://127.0.0.1:${appPort}/api/settings/status`]);
        if (res.status === 0) {
          ok = true;
          break;
        }
      }
      expect(ok).toBe(true);

      // A completed fresh setup (settings, an Admin) and a fresh-only collection, so the
      // later restore has fresh data to actually replace: "no mix of fresh and restored
      // data" is unproven without this.
      const mongoPort = freshInstall.hostPort('mongo', 27017);
      await withMongo(`mongodb://127.0.0.1:${mongoPort}/decidarr`, async () => {
        const freshAdmin = await User.create({
          plexUserId: '9999999',
          plexUsername: 'freshadmin',
          isAdmin: true,
          isApproved: true,
          sessionVersion: 0,
          preferences: { theme: 'light' },
        });
        await Settings.findByIdAndUpdate(
          'app-settings',
          { setupComplete: true, adminUserId: freshAdmin._id, plexUsername: 'freshadmin' },
          { upsert: true }
        );
        await mongoose.connection.db!.collection('freshonlymarker').insertOne({ marker: true });
      });
    }, 60000);

    test('restore.sh refuses a corrupt backup without touching the fresh install', () => {
      const corrupt = mkdtempSync(path.join(tmpdir(), 'decidarr-corrupt-'));
      writeFileSync(path.join(corrupt, 'mongo.archive.gz'), 'not a gzip archive');
      writeFileSync(path.join(corrupt, '.env'), `DECIDARR_SECRET=${OLD_SECRET}\n`);
      writeFileSync(path.join(corrupt, 'mongo-volume.id'), 'not-a-real-volume\n');

      const result = sh('bash', [restoreScript, corrupt, freshInstall.dir, '--yes'], { allowFailure: true });
      expect(result.status).not.toBe(0);
      expect(result.stderr + result.stdout).toMatch(/not a valid gzip archive|Nothing was changed/);
    });

    test('restore.sh requires explicit confirmation', () => {
      const result = sh('bash', [restoreScript, backupDir, freshInstall.dir], {
        allowFailure: true,
        input: Buffer.from('no\n'),
      });
      expect(result.status).not.toBe(0);
      expect(result.stderr + result.stdout).toMatch(/Aborted/);
    });

    test('restore.sh restores the database and configuration, and the app brings it up to date', async () => {
      const result = sh('bash', [restoreScript, backupDir, freshInstall.dir, '--yes']);
      expect(result.status).toBe(0);
      expect(result.stdout).toMatch(/Restore complete/);

      // The backup itself is never modified by a restore.
      expect(existsSync(path.join(backupDir, 'mongo.archive.gz'))).toBe(true);

      const envContents = readFileSync(path.join(freshInstall.dir, '.env'), 'utf8');
      expect(envContents).toContain(OLD_SECRET);
      expect(envContents).not.toContain(FRESH_SECRET);

      const preRestoreFiles = readdirSync(freshInstall.dir).filter((f) => f.startsWith('.env.pre-restore.'));
      expect(preRestoreFiles.length).toBe(1);
      expect(readFileSync(path.join(freshInstall.dir, preRestoreFiles[0]), 'utf8')).toContain(FRESH_SECRET);

      const mongoPort = freshInstall.hostPort('mongo', 27017);
      process.env.DECIDARR_SECRET = OLD_SECRET;
      try {
        await withMongo(`mongodb://127.0.0.1:${mongoPort}/decidarr`, async () => {
          // No mix of fresh and restored data: the fresh-only collection and the fresh
          // install's own Admin (seeded before the restore) are both gone.
          const names = (await mongoose.connection.db!.listCollections().toArray()).map((c) => c.name);
          expect(names).not.toContain('freshonlymarker');
          expect(await User.findOne({ plexUsername: 'freshadmin' })).toBeNull();

          // Users: the single-user install becomes the Admin's.
          const admin = await User.findOne({ plexUsername: 'e2euser', isAdmin: true });
          expect(admin).toBeTruthy();

          // Preferences: the Admin got the single-user install's UI preferences.
          expect(admin!.preferences?.theme).toBe('dark');

          // Settings: brought up to date, and the Admin now owns this install.
          const settings = await Settings.findById('app-settings');
          expect(settings?.adminUserId?.toString()).toBe(admin!._id.toString());

          // Stored credentials: decrypt to their ORIGINAL plaintext value, not just "some
          // current-format ciphertext" (the migration re-encrypted a legacy CryptoJS value).
          expect(settings!.getDecryptedTmdbKey()).toBe(LEGACY_PLAINTEXT.tmdbApiKey);

          // Watched history: survived, under the new Admin, exactly as the single-user
          // install had it (including the manual mark).
          const watched = await WatchedItem.findOne({ userId: admin!._id, plexId: 'movie-1' });
          expect(watched?.markedManually).toBe(true);

          // Spin history: survived, under the new Admin.
          const spin = await SpinHistoryEntry.findOne({ userId: admin!._id, plexId: 'movie-2' });
          expect(spin).toBeTruthy();
        });
      } finally {
        delete process.env.DECIDARR_SECRET;
      }
    }, 60000);
  });

  describe('old spin history with no owner, on an install that already has an Admin (not main-shaped: a later install that already migrated once)', () => {
    let oldInstall: ReturnType<typeof createInstall>;
    let freshInstall: ReturnType<typeof createInstall>;
    let backupDir: string;
    let adminUserId: string;

    beforeAll(async () => {
      oldInstall = createInstall('old', 'orphan-old', { DECIDARR_SECRET: OLD_SECRET });
      oldInstall.compose(['up', '-d', 'mongo']);
      const oldPort = oldInstall.hostPort('mongo', 27017);

      await withMongo(`mongodb://127.0.0.1:${oldPort}/decidarr`, async () => {
        const seeded = await seedV2Install(mongoose.connection.db!, OLD_SECRET);
        adminUserId = seeded.adminUserId;
        // Old spin history that was never attributed to anyone, left over on an install
        // that already has an Admin (issue #60); this must stay unowned.
        await mongoose.connection.db!.collection('spinhistoryentries').insertOne({
          userId: new Types.ObjectId(SINGLE_USER_OWNER_ID),
          plexId: 'orphan-movie',
          title: 'Orphaned Legacy Spin',
          mediaType: 'movie',
          libraryIds: ['1'],
          spunAt: new Date(),
        });
      });

      backupDir = path.join(mkdtempSync(path.join(tmpdir(), 'decidarr-orphan-backup-')), 'backup');
      sh('bash', [backupScript, oldInstall.dir, backupDir]);

      // Fixed container names: free them before the fresh install comes up (keeping
      // the old volume, so only `down`, never `down -v`).
      oldInstall.stopContainers();

      freshInstall = createInstall('fresh', 'orphan-fresh', { DECIDARR_SECRET: FRESH_SECRET, PORT: '0' });
      freshInstall.compose(['up', '-d']);
      const freshPort = freshInstall.hostPort('decidarr', 3000);
      const deadline = Date.now() + 30000;
      while (Date.now() < deadline) {
        const res = spawnSync('curl', ['-sf', `http://127.0.0.1:${freshPort}/api/settings/status`]);
        if (res.status === 0) break;
      }
    }, 120000);

    afterAll(() => {
      oldInstall?.down();
      freshInstall?.down();
      if (backupDir) rmSync(path.dirname(backupDir), { recursive: true, force: true });
    });

    test('stays unowned through restore and the app start that follows it', async () => {
      const result = sh('bash', [restoreScript, backupDir, freshInstall.dir, '--yes']);
      expect(result.status).toBe(0);

      const mongoPort = freshInstall.hostPort('mongo', 27017);
      await withMongo(`mongodb://127.0.0.1:${mongoPort}/decidarr`, async () => {
        const settings = await Settings.findById('app-settings');
        expect(settings?.adminUserId?.toString()).toBe(adminUserId);

        const orphan = await SpinHistoryEntry.findOne({ userId: new Types.ObjectId(SINGLE_USER_OWNER_ID) });
        expect(orphan).toBeTruthy();
        expect(orphan!.userId.toString()).toBe(SINGLE_USER_OWNER_ID);
      });
    }, 60000);
  });

  describe('restore.sh: ERR trap fires for a failure inside compose()', () => {
    test('a forced failure after the drop prints the partial-state message, not nothing', () => {
      // Reproduces the exact bug: `set -euo pipefail` (no errtrace) never ran this trap
      // for a failure raised through the compose() function, so a broken run exited with
      // no message at all. A corrupted copy of the drop's mongosh script forces a failure
      // at that exact point without needing a real mongorestore failure.
      const broken = path.join(mkdtempSync(path.join(tmpdir(), 'decidarr-broken-restore-')), 'restore.sh');
      const original = readFileSync(restoreScript, 'utf8');
      expect(original).toContain('dropDatabase());');
      writeFileSync(broken, original.replace('dropDatabase());', 'dropDatabase()); FORCE_FAILURE((('));

      const fresh = createFakeAppInstall('trap-fresh', { DECIDARR_SECRET: FRESH_SECRET });
      const backupDir = createMinimalBackup('trap', OLD_SECRET);
      try {
        fresh.compose(['up', '-d']);
        waitForMongo(fresh.dir);
        const result = sh('bash', [broken, backupDir, fresh.dir, '--yes'], { allowFailure: true });
        expect(result.status).not.toBe(0);
        expect(result.stdout + result.stderr).toMatch(/restore failed after the fresh database was dropped/);
        expect(result.stdout + result.stderr).toMatch(/backup .* is intact/);
      } finally {
        fresh.down();
        rmSync(path.dirname(backupDir), { recursive: true, force: true });
        rmSync(path.dirname(broken), { recursive: true, force: true });
      }
    }, 60000);
  });

  describe('restore.sh: the backup must carry a usable DECIDARR_SECRET', () => {
    let fresh: ReturnType<typeof createPlainMongo>;
    let goodBackupDir: string;
    let freshMongoUri: string;

    beforeAll(async () => {
      fresh = createPlainMongo('secret-check-fresh', { DECIDARR_SECRET: FRESH_SECRET });
      goodBackupDir = createMinimalBackup('secret-check', OLD_SECRET);
      freshMongoUri = `mongodb://127.0.0.1:${fresh.hostPort('mongo', 27017)}/decidarr`;
      // Something to prove "changes nothing" against, beyond an empty database.
      await withMongo(freshMongoUri, async () => {
        await mongoose.connection.db!.collection('settings').insertOne({ _id: 'app-settings' as never, marker: 'untouched' });
      });
    }, 60000);

    afterAll(() => {
      fresh?.down();
      if (goodBackupDir) rmSync(path.dirname(goodBackupDir), { recursive: true, force: true });
    });

    function withBackupEnv(contents: string, fn: (dir: string) => void) {
      const dir = mkdtempSync(path.join(tmpdir(), 'decidarr-badsecret-'));
      sh('cp', ['-r', goodBackupDir, path.join(dir, 'backup')]);
      writeFileSync(path.join(dir, 'backup', '.env'), contents);
      try {
        fn(path.join(dir, 'backup'));
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }

    async function assertFreshUntouched() {
      await withMongo(freshMongoUri, async () => {
        const settings = await mongoose.connection.db!.collection('settings').findOne({ _id: 'app-settings' as never });
        expect(settings?.marker).toBe('untouched');
      });
    }

    test('no DECIDARR_SECRET line at all: exits with the message, changes nothing', async () => {
      withBackupEnv('PORT=3100\n', (dir) => {
        const result = sh('bash', [restoreScript, dir, fresh.dir, '--yes'], { allowFailure: true });
        expect(result.status).not.toBe(0);
        expect(result.stderr + result.stdout).toMatch(/DECIDARR_SECRET of at least 32 characters/);
      });
      await assertFreshUntouched();
    });

    test('a DECIDARR_SECRET shorter than 32 characters: exits with the message, changes nothing', async () => {
      withBackupEnv('DECIDARR_SECRET=tooshort\n', (dir) => {
        const result = sh('bash', [restoreScript, dir, fresh.dir, '--yes'], { allowFailure: true });
        expect(result.status).not.toBe(0);
        expect(result.stderr + result.stdout).toMatch(/DECIDARR_SECRET of at least 32 characters/);
      });
      await assertFreshUntouched();
    });
  });

  describe("restore.sh: a fresh install's own COMPOSE_PROJECT_NAME survives a restore", () => {
    test('a plain `docker compose` after restore still resolves to the same project and volume', () => {
      const fresh = createFakeAppInstall('ownproject-fresh', { DECIDARR_SECRET: FRESH_SECRET });
      const customProject = `decidarr-custom-${randomUUID().slice(0, 8)}`;
      writeFileSync(path.join(fresh.dir, '.env'), `DECIDARR_SECRET=${FRESH_SECRET}\nCOMPOSE_PROJECT_NAME=${customProject}\n`);
      const backupDir = createMinimalBackup('ownproject', OLD_SECRET);
      try {
        fresh.compose(['up', '-d']);
        waitForMongo(fresh.dir);
        const volumeBefore = sh('docker', [
          'inspect',
          sh('docker', ['compose', '--project-directory', fresh.dir, 'ps', '-q', 'mongo']).stdout.trim(),
          '--format',
          '{{ range .Mounts }}{{ if eq .Destination "/data/db" }}{{ .Name }}{{ end }}{{ end }}',
        ]).stdout.trim();

        const result = sh('bash', [restoreScript, backupDir, fresh.dir, '--yes']);
        expect(result.status).toBe(0);

        // Plain `docker compose`, no -p: must still resolve to the custom project, not a
        // default one derived from the directory.
        const ps = sh('docker', ['compose', '--project-directory', fresh.dir, 'ps', '--format', '{{.Names}}']);
        expect(ps.stdout).toContain(`${customProject}-mongo`);

        const volumeAfter = sh('docker', [
          'inspect',
          sh('docker', ['compose', '--project-directory', fresh.dir, 'ps', '-q', 'mongo']).stdout.trim(),
          '--format',
          '{{ range .Mounts }}{{ if eq .Destination "/data/db" }}{{ .Name }}{{ end }}{{ end }}',
        ]).stdout.trim();
        expect(volumeAfter).toBe(volumeBefore);
        expect(volumeAfter).toContain(customProject);
      } finally {
        fresh.down();
        rmSync(path.dirname(backupDir), { recursive: true, force: true });
      }
    }, 60000);
  });

  describe('restore.sh: a failed startup migration fails the restore, and a later clean run still succeeds', () => {
    test('fails while the fake app logs a migration error, then succeeds once that stops', () => {
      const fresh = createFakeAppInstall('migfail-fresh', { DECIDARR_SECRET: FRESH_SECRET });
      const backupDir = createMinimalBackup('migfail', OLD_SECRET);
      try {
        fresh.compose(['up', '-d']);
        waitForMongo(fresh.dir);
        fresh.setFailMigration(true);

        const failed = sh('bash', [restoreScript, backupDir, fresh.dir, '--yes'], { allowFailure: true });
        expect(failed.status).not.toBe(0);
        expect(failed.stdout + failed.stderr).toMatch(/startup migration failed/);

        // The underlying problem is now fixed; --force-recreate must give the next run a
        // clean container, not one whose logs still carry the earlier failure.
        fresh.setFailMigration(false);
        const retried = sh('bash', [restoreScript, backupDir, fresh.dir, '--yes']);
        expect(retried.status).toBe(0);
        expect(retried.stdout).toMatch(/Restore complete/);
      } finally {
        fresh.down();
        rmSync(path.dirname(backupDir), { recursive: true, force: true });
      }
    }, 90000);
  });

  describe('restoring with a replacement secret, from origin/main-shaped data that never had one', () => {
    test('a brand-new DECIDARR_SECRET works: nothing is lost, since this data was never keyed by it', async () => {
      const oldInstall = createInstall('old', 'noSecret-old', {});
      const freshInstall = createInstall('fresh', 'noSecret-fresh', { DECIDARR_SECRET: FRESH_SECRET, PORT: '0' });
      let backupDir = '';
      try {
        oldInstall.compose(['up', '-d', 'mongo']);
        const oldPort = oldInstall.hostPort('mongo', 27017);
        await withMongo(`mongodb://127.0.0.1:${oldPort}/decidarr`, async () => {
          await seedSingleUserInstall(mongoose.connection.db!, legacyMasterKeyFor(MONGODB_URI_IN_COMPOSE));
        });

        backupDir = path.join(mkdtempSync(path.join(tmpdir(), 'decidarr-nosecret-backup-')), 'backup');
        sh('bash', [backupScript, oldInstall.dir, backupDir]);
        // origin/main's .env.example ships DECIDARR_SECRET empty: confirm this backup
        // really has no usable secret before testing what a replacement does.
        const backupEnv = readFileSync(path.join(backupDir, '.env'), 'utf8');
        expect(backupEnv).toMatch(/^DECIDARR_SECRET=\s*$/m);

        oldInstall.stopContainers();
        freshInstall.compose(['up', '-d']);
        const appPort = freshInstall.hostPort('decidarr', 3000);
        const deadline = Date.now() + 30000;
        while (Date.now() < deadline) {
          if (spawnSync('curl', ['-sf', `http://127.0.0.1:${appPort}/api/settings/status`]).status === 0) break;
        }

        // A brand-new secret, never referenced anywhere else in this test.
        const replacementSecret = `replacement-secret-${randomUUID()}`.padEnd(32, '0');
        writeFileSync(path.join(backupDir, '.env'), `DECIDARR_SECRET=${replacementSecret}\n`);

        const result = sh('bash', [restoreScript, backupDir, freshInstall.dir, '--yes']);
        expect(result.status).toBe(0);

        const mongoPort = freshInstall.hostPort('mongo', 27017);
        process.env.DECIDARR_SECRET = replacementSecret;
        try {
          await withMongo(`mongodb://127.0.0.1:${mongoPort}/decidarr`, async () => {
            const settings = await Settings.findById('app-settings');
            // Decrypts fine under the brand-new secret: this data was always keyed by
            // MONGODB_URI (identical in both installs), never by DECIDARR_SECRET.
            expect(settings!.getDecryptedTmdbKey()).toBe(LEGACY_PLAINTEXT.tmdbApiKey);
            expect(await findCredentialsNeedingReentry()).toEqual([]);
          });
        } finally {
          delete process.env.DECIDARR_SECRET;
        }
      } finally {
        oldInstall.down();
        freshInstall.down();
        if (backupDir) rmSync(path.dirname(backupDir), { recursive: true, force: true });
      }
    }, 90000);
  });
});
