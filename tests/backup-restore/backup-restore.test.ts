/**
 * Runs the real scripts/backup.sh and scripts/restore.sh against throwaway Docker
 * containers, seeded with old-shaped (origin/main) data, through a fresh install's
 * setup and the app's own startup migration. Needs Docker and, for the final app-start
 * check, a finished `npm run build`. Run with `npm run test:backup-restore`.
 */
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { spawnSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { seedV2Install, SINGLE_USER_OWNER_ID } from '../helpers/legacy-install-seed';
import { isCurrentCiphertext } from '@/lib/secrets';

const repoRoot = path.resolve(__dirname, '../..');
const backupScript = path.join(repoRoot, 'scripts/backup.sh');
const restoreScript = path.join(repoRoot, 'scripts/restore.sh');
const standaloneServer = path.join(repoRoot, '.next/standalone/server.js');

const OLD_SECRET = 'old-install-secret-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const FRESH_SECRET = 'fresh-install-secret-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const DB_NAME = 'decidarr';

function sh(cmd: string, args: string[], opts: { cwd?: string; input?: Buffer; allowFailure?: boolean } = {}) {
  const result = spawnSync(cmd, args, { cwd: opts.cwd, input: opts.input, encoding: 'utf8' });
  if (!opts.allowFailure && result.status !== 0) {
    throw new Error(
      `${cmd} ${args.join(' ')} failed (${result.status}):\n${result.stdout}\n${result.stderr}`
    );
  }
  return result;
}

/**
 * Sets up a throwaway Docker Compose install dir, returns helpers to drive and tear it down.
 *
 * Deliberately never passes `-p`: scripts/backup.sh and scripts/restore.sh drive
 * `docker compose` with only `--project-directory`, exactly like a real install's own
 * `docker compose up -d` would (project name defaulted from the directory name), so this
 * must use the same default to find the same containers.
 */
function createInstall(composeTemplate: string, label: string, env: Record<string, string>) {
  const dir = mkdtempSync(path.join(tmpdir(), `decidarr-${label}-`));
  writeFileSync(path.join(dir, 'docker-compose.yml'), readFileSync(composeTemplate));
  writeFileSync(
    path.join(dir, '.env'),
    Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\n') + '\n'
  );

  const compose = (args: string[], opts: { allowFailure?: boolean } = {}) =>
    sh('docker', ['compose', '--project-directory', dir, ...args], opts);

  compose(['up', '-d']);

  function hostPort(service: string, containerPort: number): string {
    const result = compose(['port', service, String(containerPort)]);
    return result.stdout.trim().split(':').pop()!;
  }

  function down() {
    compose(['down', '-v', '--timeout', '5'], { allowFailure: true });
    rmSync(dir, { recursive: true, force: true });
  }

  return { dir, compose, hostPort, down };
}

describe('backup and restore', () => {
  let oldInstall: ReturnType<typeof createInstall>;
  let freshInstall: ReturnType<typeof createInstall>;
  let backupDir: string;
  let oldAdminUserId: string;

  beforeAll(async () => {
    oldInstall = createInstall(
      path.join(__dirname, 'old-install.docker-compose.yml'),
      `br-old-${randomUUID().slice(0, 8)}`,
      { MONGODB_URI: `mongodb://mongo:27017/${DB_NAME}`, DECIDARR_SECRET: OLD_SECRET }
    );

    const oldPort = oldInstall.hostPort('mongo', 27017);
    const oldConn = await mongoose.createConnection(`mongodb://127.0.0.1:${oldPort}/${DB_NAME}`).asPromise();
    try {
      const seeded = await seedV2Install(oldConn.db!, OLD_SECRET);
      oldAdminUserId = seeded.adminUserId;

      // An install that already has an Admin can still have old spin history with no
      // owner (issue #60); this must stay unowned through backup and restore.
      await oldConn.db!.collection('spinhistoryentries').insertOne({
        userId: new Types.ObjectId(SINGLE_USER_OWNER_ID),
        plexId: 'orphan-movie',
        title: 'Orphaned Legacy Spin',
        mediaType: 'movie',
        libraryIds: ['1'],
        spunAt: new Date(),
      });
    } finally {
      await oldConn.close();
    }

    backupDir = path.join(mkdtempSync(path.join(tmpdir(), 'decidarr-backup-')), 'backup');
  }, 180000);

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
    const emptyProject = `br-empty-${randomUUID().slice(0, 8)}`;
    const empty = createInstall(
      path.join(__dirname, 'old-install.docker-compose.yml'),
      emptyProject,
      { MONGODB_URI: `mongodb://mongo:27017/${DB_NAME}`, DECIDARR_SECRET: OLD_SECRET }
    );
    try {
      const target = path.join(mkdtempSync(path.join(tmpdir(), 'decidarr-empty-')), 'backup');
      // A database with nothing in it dumps to an archive under the size floor.
      const result = sh('bash', [backupScript, empty.dir, target], { allowFailure: true });
      expect(result.status).not.toBe(0);
      expect(existsSync(target)).toBe(false);
    } finally {
      empty.down();
    }
  }, 60000);

  test('setting up the fresh install, with data the restore must fully replace', async () => {
    freshInstall = createInstall(
      path.join(__dirname, 'fresh-install.docker-compose.yml'),
      `br-fresh-${randomUUID().slice(0, 8)}`,
      { MONGODB_URI: `mongodb://mongo:27017/${DB_NAME}`, DECIDARR_SECRET: FRESH_SECRET }
    );

    const freshPort = freshInstall.hostPort('mongo', 27017);
    const freshConn = await mongoose.createConnection(`mongodb://127.0.0.1:${freshPort}/${DB_NAME}`).asPromise();
    try {
      await freshConn.db!.collection('settings').insertOne({
        _id: 'app-settings' as never,
        setupComplete: true,
        adminUserId: new Types.ObjectId(),
        approvedPlexUserIds: [],
        tautulliEnabled: false,
        overseerrFilterEnabled: false,
        syncFrequencyHours: 24,
      });
      // Must not survive the restore: the restore leaves no mix of fresh and restored data.
      await freshConn.db!.collection('freshonlymarker').insertOne({ marker: true });
    } finally {
      await freshConn.close();
    }
  });

  test('restore.sh refuses a corrupt backup without touching the fresh install', () => {
    const corrupt = mkdtempSync(path.join(tmpdir(), 'decidarr-corrupt-'));
    writeFileSync(path.join(corrupt, 'mongo.archive.gz'), 'not a gzip archive');
    writeFileSync(path.join(corrupt, '.env'), 'MONGODB_URI=mongodb://mongo:27017/decidarr\n');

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

  test('restore.sh restores the database and configuration, replacing the fresh install', async () => {
    const result = sh('bash', [restoreScript, backupDir, freshInstall.dir, '--yes']);
    expect(result.status).toBe(0);

    // The backup itself is never modified by a restore.
    expect(existsSync(path.join(backupDir, 'mongo.archive.gz'))).toBe(true);

    const envContents = readFileSync(path.join(freshInstall.dir, '.env'), 'utf8');
    expect(envContents).toContain(OLD_SECRET);

    const preRestoreFiles = readdirSync(freshInstall.dir).filter((f: string) => f.startsWith('.env.pre-restore.'));
    expect(preRestoreFiles.length).toBe(1);
    expect(readFileSync(path.join(freshInstall.dir, preRestoreFiles[0]), 'utf8')).toContain(FRESH_SECRET);

    const freshPort = freshInstall.hostPort('mongo', 27017);
    const conn = await mongoose.createConnection(`mongodb://127.0.0.1:${freshPort}/${DB_NAME}`).asPromise();
    try {
      const names = (await conn.db!.listCollections().toArray()).map((c) => c.name);
      expect(names).not.toContain('freshonlymarker');

      const settings = await conn.db!.collection('settings').findOne({ _id: 'app-settings' as never });
      expect(settings?.adminUserId?.toString()).toBe(oldAdminUserId);

      const orphan = await conn.db!
        .collection('spinhistoryentries')
        .findOne({ userId: new Types.ObjectId(SINGLE_USER_OWNER_ID) });
      expect(orphan).toBeTruthy();
    } finally {
      await conn.close();
    }

    const ps = freshInstall.compose(['ps', '--status', 'running', 'decidarr']);
    expect(ps.stdout).toMatch(/decidarr/);
  });

  test('the app starts after restore and brings the restored data up to the current format', async () => {
    expect(existsSync(standaloneServer)).toBe(true);

    const freshPort = freshInstall.hostPort('mongo', 27017);
    const appPort = 10000 + Math.floor(Math.random() * 10000);
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(appPort),
      HOSTNAME: '127.0.0.1',
      MONGODB_URI: `mongodb://127.0.0.1:${freshPort}/${DB_NAME}`,
      DECIDARR_SECRET: OLD_SECRET,
      SECURE_COOKIES: 'false',
    };

    const child = spawn(process.execPath, [standaloneServer], {
      cwd: repoRoot,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (c) => (output += c));
    child.stderr.on('data', (c) => (output += c));

    try {
      const deadline = Date.now() + 30000;
      let ok = false;
      while (Date.now() < deadline) {
        try {
          const res = await fetch(`http://127.0.0.1:${appPort}/api/settings/status`, {
            signal: AbortSignal.timeout(2000),
          });
          if (res.ok) {
            ok = true;
            break;
          }
        } catch {
          // not up yet
        }
        await new Promise((r) => setTimeout(r, 250));
      }
      expect(ok, `app never answered:\n${output}`).toBe(true);

      const conn = await mongoose.createConnection(`mongodb://127.0.0.1:${freshPort}/${DB_NAME}`).asPromise();
      try {
        // Checked on a settings-level secret, not a Plex token: exchanging a Plex
        // token also calls the real plex.tv, which this test never mocks.
        const settings = await conn.db!.collection('settings').findOne({ _id: 'app-settings' as never });
        expect(isCurrentCiphertext(settings?.tmdbApiKey ?? '')).toBe(true);

        // Still unowned: the admin already existed, so the legacy reassignment never runs.
        const orphan = await conn.db!
          .collection('spinhistoryentries')
          .findOne({ userId: new Types.ObjectId(SINGLE_USER_OWNER_ID) });
        expect(orphan).toBeTruthy();
      } finally {
        await conn.close();
      }
    } finally {
      child.kill('SIGKILL');
    }
  }, 60000);
});
