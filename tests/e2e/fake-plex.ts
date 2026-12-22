/**
 * Real HTTP servers on loopback that stand in for plex.tv and a Plex Media
 * Server during E2E. The app reaches them through its integration client and
 * URL policy like any other service: PLEX_TV_URL points plex.tv here, and the
 * private-address opt-in lets loopback through.
 */
import http from 'http';
import {
  PLEX_TV,
  defaultServerToken,
  fakePlexTv,
  plexLibraryItems,
  plexMetadata,
  plexSections,
  type FakeHandler,
} from '../helpers/fake-integrations';
import { E2E_DATASET_CONTROL_PATH, isE2eDataset, type E2eDataset } from '../../src/lib/e2e-datasets';
import { FAKE_PLEX_DATASETS, type FakeImage, type FakeTitle } from './fake-plex-datasets';
import { E2E_PLEX_SERVER_URL, E2E_PLEX_TV_URL } from './e2e-env';

export const E2E_MACHINE_ID = 'e2e-machine';

/** The access token plex.tv hands out for the fake server; the server refuses every other token. */
export const E2E_SERVER_TOKEN = defaultServerToken(E2E_MACHINE_ID);

/**
 * The dataset both fakes serve. Every spec runs against `demo`; the dev-only switch
 * (POST /api/test/dataset, and /api/test/reset back to demo) changes it through
 * E2E_DATASET_CONTROL_PATH on the fake plex.tv.
 */
let current: E2eDataset = 'demo';
const dataset = () => FAKE_PLEX_DATASETS[current];

const controlDataset: FakeHandler = async ({ method, body }) => {
  if (method !== 'POST') return Response.json({ dataset: current });
  const requested = (JSON.parse(body ?? '{}') as { dataset?: unknown }).dataset;
  if (!isE2eDataset(requested)) return Response.json({ error: 'Unknown dataset' }, { status: 400 });
  current = requested;
  return Response.json({ dataset: current });
};

const plexTv: FakeHandler = (request) => {
  if (request.url.pathname === E2E_DATASET_CONTROL_PATH) return controlDataset(request);
  return fakePlexTv({
    authToken: 'e2e-plex-token',
    account: dataset().account,
    servers: [{ name: 'E2E Server', clientIdentifier: E2E_MACHINE_ID, owned: true, uri: E2E_PLEX_SERVER_URL }],
  })(request);
};

/** The Plex image path for `image`: a size the image handler draws, or one that answers 404. */
function imagePath(plexId: string, kind: 'thumb' | 'art', image: FakeImage | undefined): string | undefined {
  if (!image) return undefined;
  return `/library/metadata/${plexId}/${kind}/${image === 'broken' ? 'missing' : `${image.width}x${image.height}`}`;
}

function listingOf(title: FakeTitle) {
  return {
    plexId: title.plexId,
    title: title.title,
    year: title.year,
    genres: title.genres,
    contentRating: title.contentRating,
    studio: title.studio,
    rating: title.rating,
    thumbPath: imagePath(title.plexId, 'thumb', title.poster),
    type: title.type ?? 'movie',
  };
}

/** One item's details, as /library/metadata/<ratingKey> returns them. */
function metadataOf(title: FakeTitle) {
  return {
    ratingKey: title.plexId,
    type: title.type ?? 'movie',
    title: title.metadataTitle ?? title.title,
    year: title.year,
    summary: title.summary,
    tagline: title.tagline,
    rating: title.rating,
    duration: title.duration,
    contentRating: title.contentRating,
    studio: title.studio,
    childCount: title.childCount,
    thumb: imagePath(title.plexId, 'thumb', title.poster),
    art: imagePath(title.plexId, 'art', title.art),
    Genre: title.genres?.map((tag) => ({ tag })),
    Director: title.directors?.map((tag) => ({ tag })),
    Role: title.actors?.map((tag) => ({ tag })),
  };
}

/** A flat placeholder image of the requested size, standing in for Plex's poster and backdrop art. */
function drawImage(width: number, height: number, seed: string): Response {
  const hue = [...seed].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 360;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="hsl(${hue},45%,38%)"/><stop offset="1" stop-color="hsl(${(hue + 60) % 360},45%,18%)"/>` +
    `</linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`;
  return new Response(svg, { headers: { 'content-type': 'image/svg+xml' } });
}

function plexLibrary(pathname: string): Response {
  if (pathname === '/identity') return Response.json({ MediaContainer: { machineIdentifier: E2E_MACHINE_ID } });
  const { sections } = dataset();
  if (pathname === '/library/sections') {
    return plexSections(sections.map(({ id, title, type }) => ({ id, title, type })));
  }
  const listing = pathname.match(/^\/library\/sections\/([^/]+)\/(all|collections)$/);
  if (listing) {
    const section = sections.find(({ id }) => id === listing[1]);
    if (!section) return new Response('not found', { status: 404 });
    return listing[2] === 'all'
      ? plexLibraryItems(section.titles.map(listingOf))
      : plexMetadata((section.collections ?? []).map((collection) => ({ ...collection, type: 'collection' })));
  }
  const image = pathname.match(/^\/library\/metadata\/([^/]+)\/(?:thumb|art)(?:\/(\d+)x(\d+)|\/(missing))?(?:\/|$)/);
  if (image) {
    if (image[4]) return new Response('not found', { status: 404 });
    return drawImage(Number(image[2] ?? 600), Number(image[3] ?? 900), image[1]);
  }
  const show = pathname.match(/^\/library\/metadata\/([^/]+)\/allLeaves$/)?.[1];
  if (show) {
    const Metadata = [1, 2, 3].map((index) => ({
      ratingKey: `${show}-e${index}`,
      title: `Fake Episode ${index}`,
      parentIndex: 1,
      index,
    }));
    return Response.json({ MediaContainer: { Metadata } });
  }
  const ratingKey = pathname.match(/^\/library\/metadata\/([^/]+)$/)?.[1];
  if (ratingKey) {
    const title = sections.flatMap((section) => section.titles).find(({ plexId }) => plexId === ratingKey);
    return Response.json({
      MediaContainer: { Metadata: [title ? metadataOf(title) : { ratingKey, title: `Fake Movie ${ratingKey}`, type: 'movie' }] },
    });
  }
  return new Response('not found', { status: 404 });
}

/**
 * The library of the current dataset, plus details and images for its items.
 * Like a real Plex server it answers only its own access token, so a plex.tv account token gets a 401.
 */
const plexServer: FakeHandler = (request) => {
  if (request.url.pathname !== '/identity' && request.headers.get('x-plex-token') !== E2E_SERVER_TOKEN) {
    return new Response('Unauthorized', { status: 401 });
  }
  return plexLibrary(request.url.pathname);
};

/** Serves `handle` on `listenUrl`, presenting each request to it as sent to `origin`. */
function serve(listenUrl: string, origin: string, handle: FakeHandler): Promise<http.Server> {
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      if (typeof value === 'string') headers.set(name, value);
    }
    const response = await handle({
      url: new URL(req.url ?? '/', origin),
      method: req.method ?? 'GET',
      headers,
      body: chunks.length ? Buffer.concat(chunks).toString() : undefined,
      address: req.socket.localAddress ?? '',
    });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  });
  const { hostname, port } = new URL(listenUrl);
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(Number(port), hostname, () => resolve(server));
  });
}

/** Starts both fakes; resolves to a function that stops them. */
export async function startFakePlex(): Promise<() => Promise<void>> {
  const servers = await Promise.all([
    serve(E2E_PLEX_TV_URL, PLEX_TV, plexTv),
    serve(E2E_PLEX_SERVER_URL, E2E_PLEX_SERVER_URL, plexServer),
  ]);
  return async () => {
    await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
  };
}
