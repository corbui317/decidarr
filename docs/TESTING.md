# Testing

## Unit and integration tests (Vitest)

```bash
npm run test           # run all tests once
npm run test:watch     # watch mode
npm run test:coverage  # coverage report (v8)
```

Run a subset:

```bash
npm run test -- tests/components/FilterPanel
```

API route tests call the handlers in-process against the test MongoDB.
`createJsonRequest` in `tests/helpers/auth.ts` sends the same-origin `Origin` header a browser sends, because cookie-authenticated writes on routes declared with `route()` (`src/lib/request/route.ts`) reject any other origin.
For a bearer client, mint a token with `issueTokenPair` from `src/lib/mobile-auth/tokens.ts` and send it as `Authorization: Bearer <token>`.

### Reply contracts

Every route declares the contract its replies follow (`response` in `route()`), taken from `@decidarr/api-contracts`.
A route that answers with something other than JSON, such as the Plex image proxy, declares `response: 'raw'` and is listed in `tests/unit/lib/route-response-contracts.test.ts`.
`src/lib/request/reply.ts` checks each JSON reply as the client will see it, after serialization: 2xx replies against the route's contract, 4xx and 5xx replies against the shared error contract (`apiErrorBodySchema`).
Fields a contract does not declare are never sent, at any depth.
In a running install a reply that breaks its contract is logged by field path (never its values) and still sent.
Under Vitest (`NODE_ENV=test`) it throws instead, so the route answers 500 and the test that reached it fails.
When a route test fails with "Reply does not match its contract", fix the handler or the contract; the log line names the fields.

### Faking integrations

Every outbound request to Plex, plex.tv, Tautulli, Overseerr and TMDb goes through the integration client in `src/lib/integrations/client.ts`, which takes an injectable fetch and DNS lookup.
Tests fake integrations there with `fakeIntegrations()` from `tests/helpers/fake-integrations.ts`, never by mocking the service modules.
It routes each request to a handler you write, records what was sent (URL, headers, the address the connection was pinned to), and can script DNS answers with `sequenceLookup()`.
By default (`tests/setup-integrations.ts`) every hostname resolves to a public test address and any request a test did not fake fails, so no test reaches the network.

## End-to-end tests (Playwright)

```bash
npm run test:e2e
```

### Mobile viewport smoke

Automated checks at 375px and 414px widths plus PWA manifest/service-worker registration:

```bash
npm run test:e2e -- tests/e2e/mobile-viewport.spec.ts
```

Manual checklist: [docs/testing/mobile-viewport-smoke.md](./testing/mobile-viewport-smoke.md).

E2E starts a local Next.js dev server on port `3101` against an isolated MongoDB instance.
All E2E connection settings live in `tests/e2e/e2e-env.ts`, which both `playwright.config.ts` and the specs import.

### E2E MongoDB lifecycle

Playwright starts its web servers in order and before any global setup, so MongoDB is a web server too.
The first web server runs `tests/e2e/start-mongo.mjs`, an in-memory `mongodb-memory-server` instance on port `27101`.
Playwright waits for that port, then starts the app with `MONGODB_URI=mongodb://127.0.0.1:27101/decidarr-e2e`.
When the run ends, Playwright sends `SIGTERM` to the Mongo process group, which stops `mongod` and removes its data directory.

- **CI** (`CI=true`): always uses the in-memory server.
- **Local dev with `E2E_MONGODB_URI` set**: no in-memory server starts, and the app and the specs use your URI instead.
  The reset route drops that database, so point it at a throwaway database.
- **Local dev reuse**: outside CI, Playwright reuses a server already listening on `27101` or `3101`.

### E2E environment variables

| Variable | Purpose |
|----------|---------|
| `E2E_MOCK_PLEX` | When `true` outside production, the test-only routes are enabled (set automatically in `playwright.config.ts`). |
| `PLEX_TV_URL` | Where the app reaches plex.tv. Playwright points it at the fake plex.tv on loopback. |
| `E2E_MONGODB_URI` | Optional, local runs only: use this MongoDB instead of the in-memory server. |
| `E2E_TEST_RESET_SECRET` | The value the test-only routes (`POST /api/test/reset`, `POST /api/test/restart`) require in the `X-E2E-Reset-Secret` header. Playwright defaults it to `decidarr-e2e-reset`. When it is unset on the server, both routes answer 403. |

### Fake Plex

Playwright's global setup (`tests/e2e/fake-plex.ts`) starts two real HTTP servers on loopback: a fake plex.tv on `127.0.0.1:3102` and a fake Plex Media Server on `127.0.0.1:3103`.
They answer with the same handlers as `tests/helpers/fake-integrations.ts`.
The app reaches them through its integration client and URL policy like any real service, which is why the E2E server runs with `DECIDARR_ALLOW_PRIVATE_URLS=true`: loopback is only allowed under that opt-in.
Production code has no E2E branch for Plex.

### Legacy upgrade seed

The upgrade spec writes a pre-`DECIDARR_SECRET` install (CryptoJS ciphertext, master key derived from `MONGODB_URI`) straight into the E2E MongoDB.
It then calls `POST /api/test/restart`, which boots that data the way a restart after the upgrade would, so the secret migration runs before the next request.
The seed data comes from `tests/helpers/legacy-install-seed.ts`, which the Vitest upgrade test (`tests/api/legacy-upgrade.test.ts`) shares.
Its `seedSingleUserInstall` writes an install from before Decidarr had users: no user documents, only the settings-level Plex token, and data under the single-user owner id.
No application code imports it, and the restart route answers 404 in production.

## Lint, typecheck, and build

```bash
npm run lint
npm run typecheck
npm run build
```

`typecheck` runs `tsc --noEmit` and catches TypeScript errors without a full Next.js build.

## CI pipeline order

From `.github/workflows/test.yml`:

1. **test** job: `npm ci` → `npm run lint` → `npm run typecheck` → `npm run test` → `npm run test:coverage` → `npm run build`
2. **e2e** job (after test passes): `npm ci` → Playwright browser install → `npm run test:e2e`

On pushes to `main` and on `v*` tags, `.github/workflows/docker.yml` calls this workflow and publishes the image only after every job in it passes.
