/**
 * The return address Plex is given after sign-in, asked of the standalone server bound to
 * 0.0.0.0 as the Docker image runs it. Needs a finished `npm run build`.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const standaloneServer = path.join(root, '.next', 'standalone', 'server.js');
const SETUP_SECRET = 'boot-test-setup-secret';

let mongo;
let plexTv;
const children = [];

before(async () => {
  mongo = await MongoMemoryServer.create();
  plexTv = createServer((request, response) => {
    response.writeHead(201, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ id: 1, code: 'pin-code' }));
  }).listen(0, '127.0.0.1');
  await once(plexTv, 'listening');
});

after(async () => {
  for (const child of children) child.kill('SIGKILL');
  plexTv?.close();
  await mongo?.stop();
});

async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  return port;
}

/** Starts the server with `appEnv` and returns its base URL once it answers. */
async function start(appEnv) {
  const port = await freePort();
  const env = {
    ...process.env,
    NODE_ENV: 'production',
    PORT: String(port),
    HOSTNAME: '0.0.0.0',
    MONGODB_URI: mongo.getUri(`decidarr-${port}`),
    DECIDARR_SECRET: 'x'.repeat(32),
    DECIDARR_SETUP_SECRET: SETUP_SECRET,
    DECIDARR_ALLOW_PRIVATE_URLS: 'true', // the fake plex.tv is on loopback
    PLEX_TV_URL: `http://127.0.0.1:${plexTv.address().port}`,
  };
  delete env.APP_URL;
  delete env.NEXTAUTH_URL;
  Object.assign(env, appEnv);

  const child = spawn(process.execPath, [standaloneServer], { cwd: root, env, stdio: 'ignore' });
  children.push(child);

  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      await fetch(base, { signal: AbortSignal.timeout(2_000) });
      return base;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  throw new Error('server never answered');
}

/** The `forwardUrl` each sign-in start puts in its Plex link, with a forged Host to try to move it. */
async function returnAddresses(base) {
  const forged = { 'X-Forwarded-Host': 'evil.example', 'X-Forwarded-Proto': 'https' };
  const headers = { ...forged, 'Content-Type': 'application/json', 'X-Decidarr-Setup-Secret': SETUP_SECRET };
  const starts = [
    ['/api/auth/plex/start', undefined],
    ['/api/mobile/auth/start', JSON.stringify({ deviceId: 'boot-test' })],
  ];
  return Promise.all(
    starts.map(async ([route, body]) => {
      const response = await fetch(base + route, { method: 'POST', headers, body });
      assert.equal(response.status, 200, `${route}: ${await response.clone().text()}`);
      const { authUrl } = await response.json();
      return new URLSearchParams(authUrl.split('#?')[1]).get('forwardUrl');
    })
  );
}

const CASES = [
  ['APP_URL', { APP_URL: 'https://decidarr.example.com/' }, 'https://decidarr.example.com/'],
  ['the NEXTAUTH_URL fallback', { NEXTAUTH_URL: 'http://localhost:3979' }, 'http://localhost:3979/'],
  ['no configured address', {}, null],
  ['an APP_URL without a scheme', { APP_URL: 'localhost:3979' }, null],
];

for (const [name, appEnv, expected] of CASES) {
  test(`Plex sign-in links with ${name}`, async () => {
    const base = await start(appEnv);
    assert.deepEqual(await returnAddresses(base), [expected, expected]);
  });
}
