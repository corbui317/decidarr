/**
 * The library item store: the one place that reads and writes cached library items.
 *
 * Every read takes a Session and the requested library ids, and works out here which of those
 * libraries the person can open, so no caller can skip that check. No ids means no libraries.
 *
 * Item metadata and enrichment are shared per server and library, so enrichment work is not
 * repeated. Visibility is per user: each user's visible item keys are fetched with that user's
 * own Plex server token and stored separately, and every read intersects the two, so a Friend
 * with Plex label or content-rating restrictions never receives a title Plex hides from them,
 * and one user's sync never changes another user's pool. A visible set is re-confirmed with
 * Plex once it is older than VISIBILITY_BOUND_MS, so a restriction the Admin adds or tightens
 * applies within that bound rather than at the next library sync.
 */
import { tmdbApiKey } from '@/lib/integration-settings';
import type { LibraryFilterOptionsResponse, MediaType, PlexCollection } from '@decidarr/api-contracts';
import type { ILibraryItem } from '@/lib/models/LibraryCache';
import { getOrCreateSettings, type ISettings } from '@/lib/models/Settings';
import { DomainError } from '@/lib/request/errors';
import type { Session } from '@/lib/request/session';
import { isPlexSignInRequired, PlexService, type PlexLibrary } from '@/lib/services/plex';
import { TMDbService } from '@/lib/services/tmdb';
import { enrichWithOverseerr } from '@/lib/services/overseerr-sync';
import { createLogger } from '@/lib/logger';
import { chunkedStorage, dropAllChunkedLibraries } from './chunked-storage';
import type { LibraryStorage, StoredLibrary, VisibleSet } from './storage';

const logger = createLogger('LibraryStore');

const storage: LibraryStorage = chunkedStorage;

/** How one Session reaches the configured Plex server. */
interface LibraryAccess {
  userId: string;
  plexToken: string;
  plexServerUrl: string;
  plexMachineId: string | null;
}

async function accessFor(session: Session): Promise<LibraryAccess> {
  const settings = await getOrCreateSettings();
  return {
    userId: session.userId.toString(),
    plexToken: session.plex.token,
    plexServerUrl: session.plex.serverUrl,
    plexMachineId: settings.plexMachineId || null,
  };
}

const plexFor = (access: LibraryAccess) =>
  new PlexService(access.plexToken, access.plexServerUrl, access.plexMachineId);

/** The storage key for the configured Plex server. */
function serverOf(access: LibraryAccess): string {
  return access.plexMachineId || 'unknown';
}

const SECTIONS_TTL_MS = 60_000;
const sectionsCache = new Map<string, { sections: PlexLibrary[]; expiresAt: number }>();

/** Drops cached library access, of one user or (after a Plex server change) of everyone. */
export function forgetLibraryAccess(userId?: string): void {
  if (!userId) return sectionsCache.clear();
  for (const key of Array.from(sectionsCache.keys())) {
    if (key.startsWith(`${userId}:`)) sectionsCache.delete(key);
  }
}

const accessKey = (access: LibraryAccess) => `${access.userId}:${access.plexMachineId ?? ''}`;

/** Asks Plex which movie and show sections this user's own server token opens, and remembers the answer. */
async function fetchSections(access: LibraryAccess): Promise<PlexLibrary[]> {
  const sections = (await plexFor(access).getLibrarySections()).filter(
    (section) => section.type === 'movie' || section.type === 'show'
  );
  sectionsCache.set(accessKey(access), { sections, expiresAt: Date.now() + SECTIONS_TTL_MS });
  return sections;
}

/** The same answer for the access check on each read, asked of Plex at most once a minute. */
async function openSections(access: LibraryAccess): Promise<PlexLibrary[]> {
  const cached = sectionsCache.get(accessKey(access));
  return cached && cached.expiresAt > Date.now() ? cached.sections : fetchSections(access);
}

/** The requested libraries this user can open, each once, in the order asked. */
async function openIds(access: LibraryAccess, libraryIds: string[]): Promise<string[]> {
  if (libraryIds.length === 0) return [];
  const open = new Set((await openSections(access)).map((section) => section.id));
  return [...new Set(libraryIds)].filter((id) => open.has(id));
}

/**
 * The libraries this Session can open, as Plex lists them now: the library list is where a newly
 * shared library, or a token Plex has stopped accepting, must show at once.
 */
export async function sectionsFor(session: Session): Promise<PlexLibrary[]> {
  return fetchSections(await accessFor(session));
}

/** The collections of the requested libraries this Session can open, by title. */
export async function collectionsFor(session: Session, libraryIds: string[]): Promise<PlexCollection[]> {
  const access = await accessFor(session);
  const plex = plexFor(access);
  const perLibrary = await Promise.all(
    (await openIds(access, libraryIds)).map(async (libraryId) => {
      try {
        return (await plex.getCollections(libraryId)).map(({ ratingKey, title, childCount }) => ({
          ratingKey,
          title,
          childCount,
          libraryId,
        }));
      } catch (err) {
        if (isPlexSignInRequired(err)) throw err;
        logger.warn('Failed to get collections for library', { libraryId, error: (err as Error).message });
        return [];
      }
    })
  );
  return perLibrary.flat().sort((a, b) => a.title.localeCompare(b.title));
}

export interface LibraryView {
  /** The requested libraries this user can open; empty when none of them is shared with them. */
  libraryIds: string[];
  /** The requested libraries' items this user may see. */
  items: ILibraryItem[];
  /** When this user's view of the requested libraries was last synced from Plex; null when none was. */
  lastSyncedAt: Date | null;
  /** False when this call had to sync any of the libraries from Plex first. */
  fromCache: boolean;
}

/**
 * How stale a user's visible set may be, counted from when its Plex listing was requested:
 * past this, a read first re-fetches the user's view from Plex (one listing request per user
 * and library), and fails rather than serving titles Plex has not confirmed. The same bound
 * as the accessible-sections cache.
 */
export const VISIBILITY_BOUND_MS = 60_000;

const isExpired = (record: { expiresAt: Date }) => record.expiresAt.getTime() <= Date.now();
const isUnconfirmed = (visible: VisibleSet) => Date.now() - visible.lastSyncedAt.getTime() > VISIBILITY_BOUND_MS;

/**
 * Whether this user's view of a library must be fetched before it can be read: never synced,
 * expired, or naming items the shared metadata no longer holds (it was rebuilt or lost).
 */
function needsSync(library: StoredLibrary | undefined, visible: VisibleSet | undefined): boolean {
  if (!library || !visible || isExpired(library) || isExpired(visible)) return true;
  const shared = new Set(library.items.map((item) => item.plexId));
  return visible.plexIds.some((plexId) => !shared.has(plexId));
}

async function read(access: LibraryAccess, libraryIds: string[]) {
  const server = serverOf(access);
  const [libraries, visible] = await Promise.all([
    storage.readLibraries(server, libraryIds),
    storage.readVisibility(server, access.userId, libraryIds),
  ]);
  return {
    libraries: new Map(libraries.map((library) => [library.libraryId, library])),
    visible: new Map(visible.map((set) => [set.libraryId, set])),
  };
}

/**
 * Refresh rounds one read may run. A later round only follows one that joined a refresh
 * already in flight, so the next round starts its own listing and two rounds normally settle.
 */
const MAX_REFRESH_ROUNDS = 3;

/**
 * The items of `libraryIds` that this user may see, optionally only those of one media type.
 * A library this user has no current view of is first synced with their own server token.
 * A view is served only while its listing is within VISIBILITY_BOUND_MS or was requested after
 * this read began (Plex or enrichment may take longer than the bound); a view joined from an
 * older refresh is confirmed again, and a read that cannot get one fails as unconfirmed.
 * `refresh` syncs the libraries from Plex first, whatever is cached.
 */
export async function itemsFor(
  session: Session,
  { libraryIds: requested, mediaType, refresh }: { libraryIds: string[]; mediaType?: MediaType; refresh?: boolean }
): Promise<LibraryView> {
  const access = await accessFor(session);
  const libraryIds = await openIds(access, requested);
  if (refresh) await Promise.all(libraryIds.map((id) => syncLibrary(access, id)));
  const startedAt = Date.now();
  let { libraries, visible } = await read(access, libraryIds);
  const wanted = libraryIds.filter((id) => !mediaType || (libraries.get(id)?.mediaType ?? mediaType) === mediaType);
  const servable = (set: VisibleSet) => !isUnconfirmed(set) || set.lastSyncedAt.getTime() >= startedAt;

  let fromCache = !refresh;
  for (let round = 0; ; round++) {
    const stale = wanted.filter((id) => needsSync(libraries.get(id), visible.get(id)));
    const unconfirmed = wanted.filter((id) => !stale.includes(id) && !servable(visible.get(id)!));
    if (stale.length === 0 && unconfirmed.length === 0) break;
    if (round === MAX_REFRESH_ROUNDS) throw new DomainError('INTEGRATION_UNAVAILABLE');
    if (stale.length > 0) fromCache = false;
    await Promise.all([
      ...stale.map((id) => syncLibrary(access, id)),
      ...unconfirmed.map((id) => confirmVisibility(access, libraries.get(id)!, visible.get(id)!)),
    ]);
    ({ libraries, visible } = await read(access, libraryIds));
  }

  const items: ILibraryItem[] = [];
  let lastSyncedAt: Date | null = null;
  for (const id of wanted) {
    const library = libraries.get(id);
    const set = visible.get(id);
    if (!library || !set || (mediaType && library.mediaType !== mediaType)) continue;
    const keys = new Set(set.plexIds);
    items.push(...library.items.filter((item) => keys.has(item.plexId)));
    if (!lastSyncedAt || set.lastSyncedAt < lastSyncedAt) lastSyncedAt = set.lastSyncedAt;
  }

  return { libraryIds, items, lastSyncedAt, fromCache };
}

export interface LibraryFacets {
  genres: string[];
  /** Null when no visible item has a year. */
  years: LibraryFilterOptionsResponse['yearRange'] | null;
  contentRatings: string[];
  studios: string[];
  /** Null when no visible item has a rating. */
  ratingRange: LibraryFilterOptionsResponse['ratingRange'] | null;
}

const RATING_ORDER = [
  'G', 'TV-G', 'TV-Y', 'TV-Y7',
  'PG', 'TV-PG',
  'PG-13', 'TV-14',
  'R', 'TV-MA', 'NC-17',
  'NR', 'Not Rated', 'Unrated',
];

/** A rating's place in RATING_ORDER: its exact entry, else the first entry it contains (e.g. "gb/PG"). */
function ratingRank(rating: string): number {
  const upper = rating.toUpperCase();
  const exact = RATING_ORDER.findIndex((r) => r.toUpperCase() === upper);
  return exact !== -1 ? exact : RATING_ORDER.findIndex((r) => upper.includes(r.toUpperCase()));
}

function compareContentRatings(a: string, b: string): number {
  const aIndex = ratingRank(a);
  const bIndex = ratingRank(b);
  if (aIndex === -1 && bIndex === -1) return a.localeCompare(b);
  if (aIndex === -1) return 1;
  if (bIndex === -1) return -1;
  return aIndex - bIndex;
}

/** The filter values present among the items of `libraryIds` this user may see. */
export async function facets(session: Session, libraryIds: string[]): Promise<LibraryFacets> {
  const { items } = await itemsFor(session, { libraryIds });

  const genres = new Set<string>();
  const contentRatings = new Set<string>();
  const studios = new Set<string>();
  const years: number[] = [];
  const ratings: number[] = [];
  for (const item of items) {
    item.genres?.forEach((genre) => genres.add(genre));
    if (item.contentRating) contentRatings.add(item.contentRating);
    if (item.studio) studios.add(item.studio);
    if (item.year) years.push(item.year);
    if (item.rating !== undefined && item.rating !== null) ratings.push(item.rating);
  }

  return {
    genres: Array.from(genres).sort(),
    years: years.length ? { min: Math.min(...years), max: Math.max(...years) } : null,
    contentRatings: Array.from(contentRatings).sort(compareContentRatings),
    studios: Array.from(studios).sort(),
    ratingRange: ratings.length
      ? { min: Math.floor(Math.min(...ratings)), max: Math.ceil(Math.max(...ratings)) }
      : null,
  };
}

const inFlight = new Map<string, Promise<void>>();

/** Runs `work` once for concurrent callers of the same kind of refresh of one user's library. */
function once(kind: string, access: LibraryAccess, libraryId: string, work: () => Promise<void>): Promise<void> {
  const key = `${kind}:${access.userId}:${serverOf(access)}:${libraryId}`;
  let running = inFlight.get(key);
  if (!running) {
    running = work().finally(() => inFlight.delete(key));
    inFlight.set(key, running);
  }
  return running;
}

/**
 * Fetches this user's view of a library with their own server token, stores it as their
 * visible set, and merges its items into the shared metadata. It never changes another
 * user's visible set, and keeps every shared item another user can still see. Concurrent
 * syncs of the same user's library share one fetch.
 */
function syncLibrary(access: LibraryAccess, libraryId: string): Promise<void> {
  return once('sync', access, libraryId, () => fetchAndStore(access, libraryId));
}

/**
 * Re-fetches this user's view of a library and replaces only their visible set, keeping its
 * expiry so the library sync runs on its usual schedule. A view naming a title the shared
 * metadata lacks (newly added in Plex) is stored by a full sync instead. Concurrent
 * confirmations of the same user's library share one fetch.
 */
function confirmVisibility(access: LibraryAccess, library: StoredLibrary, visible: VisibleSet): Promise<void> {
  return once('confirm', access, library.libraryId, async () => {
    // A caller that read the set just before another confirmation finished finds it fresh here.
    const [current] = await storage.readVisibility(serverOf(access), access.userId, [library.libraryId]);
    if (current && !isUnconfirmed(current)) return;
    const plex = plexFor(access);
    const lastSyncedAt = new Date();
    const plexIds = (await plex.getLibraryItems(library.libraryId)).map((item) => item.plexId);
    const shared = new Set(library.items.map((item) => item.plexId));
    if (plexIds.some((plexId) => !shared.has(plexId))) {
      return syncLibrary(access, library.libraryId);
    }
    await storage.writeVisibility(serverOf(access), access.userId, {
      libraryId: library.libraryId,
      plexIds,
      lastSyncedAt,
      expiresAt: visible.expiresAt,
    });
  });
}

async function fetchAndStore(access: LibraryAccess, libraryId: string): Promise<void> {
  const settings = await getOrCreateSettings();
  const server = serverOf(access);
  const plex = plexFor(access);

  const section = (await openSections(access)).find((s) => s.id === libraryId);
  if (!section) {
    throw new DomainError('NOT_FOUND', 'Library not found');
  }

  // The view's age runs from when Plex was asked, not from when enrichment finished.
  const lastSyncedAt = new Date();
  const fresh = (await plex.getLibraryItems(libraryId)) as ILibraryItem[];
  const [existing] = await storage.readLibraries(server, [libraryId]);

  mergeExistingEnrichment(fresh, existing?.items);
  await enrichWithTmdb(fresh, section.type, settings);
  await enrichWithOverseerr(fresh, section.type, settings, existing?.items);

  const freshKeys = new Set(fresh.map((item) => item.plexId));
  const othersKeys = await storage.keysVisibleToOthers(server, libraryId, access.userId);
  const keptForOthers = (existing?.items ?? []).filter(
    (item) => !freshKeys.has(item.plexId) && othersKeys.has(item.plexId)
  );

  const expiresAt = new Date(lastSyncedAt.getTime() + settings.syncFrequencyHours * 60 * 60 * 1000);

  // The shared metadata outlives the sync interval, which the visible set's expiry drives:
  // the next sync needs what enrichment already found, and which items it has already tried.
  const keptUntil = new Date(lastSyncedAt.getTime() + METADATA_RETENTION_MS);

  // Shared metadata first: until the visible set is written, reads intersect the old set with a superset.
  await storage.writeLibrary(server, {
    libraryId,
    libraryName: section.title,
    mediaType: section.type,
    items: [...fresh, ...keptForOthers],
    lastSyncedAt,
    expiresAt: keptUntil,
  });
  await storage.writeVisibility(server, access.userId, {
    libraryId,
    plexIds: Array.from(freshKeys),
    lastSyncedAt,
    expiresAt,
  });
}

const ENRICHMENT_FIELDS = [
  'tmdbId',
  'contentRating',
  'rating',
  'tmdbRating',
  'studio',
  'networks',
  'studios',
  'enrichedAt',
  'attemptedEnrichmentAt',
  'overseerrStatus',
  'overseerrSyncedAt',
] as const;

function copyField<K extends keyof ILibraryItem>(target: ILibraryItem, source: ILibraryItem, field: K): void {
  target[field] = source[field];
}

/** Whether Plex now calls this item something else, as after a Fix Match. */
const rematched = (fresh: ILibraryItem, stored: ILibraryItem) =>
  fresh.title !== stored.title ||
  fresh.year !== stored.year ||
  (!!fresh.tmdbId && !!stored.tmdbId && fresh.tmdbId !== stored.tmdbId);

/** Keeps enrichment the shared metadata already has for items Plex returned without it. */
function mergeExistingEnrichment(items: ILibraryItem[], existingItems?: ILibraryItem[]): void {
  if (!existingItems?.length) return;

  const byPlexId = new Map(existingItems.map((item) => [item.plexId, item]));
  for (const item of items) {
    const existing = byPlexId.get(item.plexId);
    if (!existing || rematched(item, existing)) continue;

    for (const field of ENRICHMENT_FIELDS) {
      const freshValue = item[field];
      const freshMissing =
        freshValue == null || freshValue === '' || (Array.isArray(freshValue) && freshValue.length === 0);
      if (freshMissing && existing[field] != null) {
        copyField(item, existing, field);
      }
    }
  }
}

/** How long shared metadata is kept after its last sync; longer than the longest sync interval. */
const METADATA_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

const ENRICHMENT_RETRY_HOURS = 24;
const ENRICHMENT_BATCH_SIZE = 50;

/** When TMDb was last asked about this item; 0 when it never was. */
const lastTried = (item: ILibraryItem) => (item.attemptedEnrichmentAt ?? item.enrichedAt)?.getTime() ?? 0;

/** Whether TMDb could still add something, and has not been asked in the last day. */
function isDueForEnrichment(item: ILibraryItem): boolean {
  const complete = item.tmdbId && item.contentRating && item.rating && item.studio;
  return !complete && Date.now() - lastTried(item) >= ENRICHMENT_RETRY_HOURS * 60 * 60 * 1000;
}

/**
 * Fills TMDb ids, ratings, certifications and studios into up to one batch of items, in place.
 * Never-tried items go first, then the longest-untried, so successive syncs reach every item.
 */
async function enrichWithTmdb(items: ILibraryItem[], mediaType: MediaType, settings: ISettings): Promise<void> {
  const apiKey = tmdbApiKey(settings);
  if (!apiKey) return;

  const itemsToEnrich = items
    .filter(isDueForEnrichment)
    .sort((a, b) => lastTried(a) - lastTried(b))
    .slice(0, ENRICHMENT_BATCH_SIZE);
  if (itemsToEnrich.length === 0) return;

  try {
    const enrichments = await new TMDbService(apiKey).enrichBatch(
      itemsToEnrich.map((item) => ({
        tmdbId: item.tmdbId ? Number(item.tmdbId) : undefined,
        title: item.title,
        year: item.year,
        contentRating: item.contentRating,
        rating: item.rating,
        studio: item.studio,
      })),
      mediaType
    );

    enrichments.forEach((enrichment, i) => {
      const item = itemsToEnrich[i];
      item.attemptedEnrichmentAt = new Date();

      if (enrichment.tmdbId && !item.tmdbId) {
        item.tmdbId = String(enrichment.tmdbId);
        item.enrichedAt = item.attemptedEnrichmentAt;
      }
      if (enrichment.certification && !item.contentRating) {
        item.contentRating = enrichment.certification;
      }
      if (enrichment.rating && !item.rating) {
        item.rating = enrichment.rating;
        item.tmdbRating = enrichment.rating;
      }
      if (!item.studio) {
        if (mediaType === 'show' && enrichment.networks?.length) {
          item.studio = enrichment.networks[0];
          item.networks = enrichment.networks;
        } else if (enrichment.studios?.length) {
          item.studio = enrichment.studios[0];
          item.studios = enrichment.studios;
        }
      }
    });
  } catch (err) {
    // Only TMDb is called here; a Plex sign-in failure cannot surface from this block.
    logger.error('Batch enrichment error', { error: (err as Error).message });
  }
}

/**
 * Drops every stored library listing and visibility record, so the next read syncs from Plex
 * again, and cached access with it. Only the dev-only E2E dataset switch uses it, after the fake Plex changes its library.
 */
export async function dropAllStoredLibraries(): Promise<void> {
  forgetLibraryAccess();
  await dropAllChunkedLibraries();
}
