'use client';

import { useCallback, useEffect, useState } from 'react';
import { Film, Tv, X } from 'lucide-react';
import { spinHistoryApi, SpinHistoryEntry } from '@/lib/api';
import { episodeCode } from '@decidarr/api-contracts';
import { plexImageUrl } from '@/lib/plex-image';
import { formatRelativeTime } from '@/lib/format';
import { Filters } from '@decidarr/api-contracts';

interface RecentSpinsProps {
  refreshKey?: number;
  onReapply?: (entry: SpinHistoryEntry) => void;
  onRevisit?: (entry: SpinHistoryEntry) => void;
}

function SpinThumb({ entry }: { entry: SpinHistoryEntry }) {
  const imageUrl = entry.posterUrl || plexImageUrl(entry.thumbPath) || null;
  const [failed, setFailed] = useState(false);
  const TypeIcon = entry.mediaType === 'show' ? Tv : Film;
  return (
    <div className="w-10 h-14 flex-shrink-0 rounded overflow-hidden bg-decidarr-well flex items-center justify-center">
      {imageUrl && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element -- Plex images come from the cookie-authenticated /api/plex/image proxy, which the next/image optimizer cannot fetch
        <img
          src={imageUrl}
          alt=""
          className="w-full h-full object-cover"
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      ) : (
        <TypeIcon className="h-4 w-4 text-decidarr-text-muted" aria-hidden="true" />
      )}
    </div>
  );
}

const COUNT_KEY = 'decidarr:recent-spins-count';

/** Rows the list had last time, so the loading skeleton takes the size the list is about to have. */
function readStoredCount(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const n = Number(window.localStorage.getItem(COUNT_KEY));
    return Number.isInteger(n) && n > 0 ? Math.min(n, 10) : 0;
  } catch {
    return 0;
  }
}

export default function RecentSpins({ refreshKey = 0, onReapply, onRevisit }: RecentSpinsProps) {
  const [items, setItems] = useState<SpinHistoryEntry[]>([]);
  // Only true until the first answer: a refresh keeps the current list on screen instead of
  // collapsing it to a "Loading..." card and growing it back.
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // The dashboard only mounts this after sign-in on the client, so reading storage here cannot mismatch a server render.
  const [skeletonRows] = useState(readStoredCount);

  const loadHistory = useCallback(async () => {
    try {
      const data = await spinHistoryApi.list(1, 10);
      setItems(data.items);
      setError(null);
      try {
        window.localStorage.setItem(COUNT_KEY, String(data.items.length));
      } catch {
        // Storage can be unavailable (private mode); the skeleton then falls back to the empty size.
      }
    } catch (err) {
      console.error('Failed to load spin history:', err);
      setError('Could not load recent spins');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory, refreshKey]);

  const handleDelete = async (id: string) => {
    try {
      await spinHistoryApi.delete(id);
      setItems((prev) => prev.filter((item) => item._id !== id));
    } catch (err) {
      console.error('Failed to delete spin history entry:', err);
    }
  };

  if (loading) {
    return (
      <div className="card">
        <h3 className={`font-semibold max-lg:sr-only ${skeletonRows > 0 ? 'mb-3' : 'mb-2'}`}>Recent Spins</h3>
        {skeletonRows > 0 ? (
          <ul className="divide-y divide-decidarr-border" aria-hidden="true">
            {Array.from({ length: skeletonRows }, (_, i) => (
              <li key={i} className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1 py-2">
                <div className="w-10 h-14 flex-shrink-0 rounded bg-decidarr-well animate-pulse" />
                <div className="flex-1 min-w-[6.5rem] space-y-1">
                  <div className="h-5 w-2/3 rounded bg-decidarr-well animate-pulse" />
                  <div className="h-4 w-1/3 rounded bg-decidarr-well animate-pulse" />
                </div>
                <div className="h-[44px]" />
              </li>
            ))}
          </ul>
        ) : (
          <div className="h-5 w-1/2 rounded bg-decidarr-well animate-pulse" aria-hidden="true" />
        )}
        <p className="sr-only" role="status">Loading recent spins</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="card">
        <h3 className="font-semibold mb-2 max-lg:sr-only">Recent Spins</h3>
        <p className="text-decidarr-text-muted text-sm">{error}</p>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="card">
        <h3 className="font-semibold mb-2 max-lg:sr-only">Recent Spins</h3>
        <p className="text-decidarr-text-muted text-sm">No spins recorded yet.</p>
      </div>
    );
  }

  return (
    <div className="card">
      <h3 className="font-semibold mb-3 max-lg:sr-only">Recent Spins</h3>
      <ul className="divide-y divide-decidarr-border">
        {items.map((entry) => (
          <li
            key={entry._id}
            className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1 py-2"
          >
            <SpinThumb entry={entry} />
            <div className="flex-1 min-w-[6.5rem]">
              <p dir="auto" title={entry.title} className="text-decidarr-text text-sm font-medium truncate">{entry.title}</p>
              <p className="text-decidarr-text-muted text-xs">
                {entry.episode && episodeCode(entry.episode) ? `${episodeCode(entry.episode)} · ` : ''}
                {entry.year ? `${entry.year} · ` : ''}
                {formatRelativeTime(entry.spunAt)}
              </p>
            </div>
            <div className="flex flex-shrink-0 items-center">
              {Boolean(entry.filtersSnapshot) && onReapply && (
                <button
                  type="button"
                  onClick={() => onReapply(entry)}
                  className="btn btn-ghost !px-2 text-xs"
                  title="Reapply filters"
                >
                  Filters
                </button>
              )}
              {onRevisit && (
                <button
                  type="button"
                  onClick={() => onRevisit(entry)}
                  className="btn btn-ghost !px-2 text-xs"
                  title="View result"
                >
                  View
                </button>
              )}
              <button
                type="button"
                onClick={() => handleDelete(entry._id)}
                className="btn btn-ghost w-11 !px-0 hover:!text-decidarr-error"
                title="Remove from history"
                aria-label={`Remove ${entry.title} from history`}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function historyFiltersToFilters(snapshotInput?: unknown): Filters | null {
  if (!snapshotInput || typeof snapshotInput !== 'object') return null;
  const snapshot = snapshotInput as Filters | Record<string, unknown>;
  if ('genres' in snapshot && Array.isArray(snapshot.genres)) {
    return snapshot as Filters;
  }
  return {
    genres: Array.isArray(snapshot.genres) ? (snapshot.genres as string[]) : [],
    yearRange: (snapshot.yearRange as Filters['yearRange']) ?? null,
    contentRatings: Array.isArray(snapshot.contentRatings)
      ? (snapshot.contentRatings as string[])
      : [],
    studios: Array.isArray(snapshot.studios) ? (snapshot.studios as string[]) : [],
    ratingRange: (snapshot.ratingRange as Filters['ratingRange']) ?? null,
    ratingFilter: typeof snapshot.ratingFilter === 'string' ? snapshot.ratingFilter : null,
    unwatchedOnly: Boolean(snapshot.unwatchedOnly),
    collections: Array.isArray(snapshot.collections) ? (snapshot.collections as string[]) : [],
  };
}
