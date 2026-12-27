'use client';

import { useState, useCallback, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Check, ChevronDown, Eye, Film, Globe, LoaderCircle, Monitor, Play, Smartphone, Star, TriangleAlert, Tv,
  type LucideIcon,
} from 'lucide-react';
import { episodeName, type Episode } from '@decidarr/api-contracts';
import { EASE_OUT } from '@/lib/motion';
import { watchedApi } from '@/lib/api';
import type { WatchedMediaType } from '@/lib/validation/watched';
import { resolveItemImageUrls } from '@/lib/plex-image';
import { useAuth } from '@/context/AuthContext';
import { displayContentRating, formatCount, formatNumber, formatRuntime } from '@/lib/format';

interface Item {
  plexId: string;
  title: string;
  type: string;
  year?: number;
  rating?: number;
  duration?: number;
  contentRating?: string;
  seasonCount?: number;
  art?: string;
  posterUrl?: string;
  tagline?: string;
  genres?: string[];
  summary?: string;
  directors?: string[];
  actors?: string[];
  studio?: string;
  tmdbRating?: number;
  networks?: string[];
  studios?: string[];
  overseerrStatus?: 'available' | 'partially_available' | null;
}

interface PlayLinks {
  web: string;
  app: string;
  ios: string;
  android: string;
  machineId: string | null;
}

interface TMDbData {
  voteAverage?: number;
  runtime?: number;
  tagline?: string;
  overview?: string;
}

interface PlayDevice {
  id: 'web' | 'app' | 'ios' | 'android';
  name: string;
  icon: LucideIcon;
  description: string;
}

const MAX_CAST = 5;

const PLAY_DEVICES: PlayDevice[] = [
  { id: 'web', name: 'Plex Web', icon: Globe, description: 'Open in browser' },
  { id: 'app', name: 'Desktop App', icon: Monitor, description: 'macOS / Windows' },
  { id: 'ios', name: 'Apple TV / iOS', icon: Smartphone, description: 'iPhone, iPad, Apple TV' },
  { id: 'android', name: 'Android / Shield', icon: Tv, description: 'Android TV, NVIDIA Shield' },
];

interface MovieCardProps {
  item: Item;
  /** The drawn episode of a show; the play links then open it. */
  episode?: Episode;
  tmdb?: TMDbData;
  isWatched?: boolean;
  onWatchedChange?: (watched: boolean) => void;
  playLinks?: PlayLinks | null;
}

export default function MovieCard({ item, episode, tmdb, isWatched = false, onWatchedChange, playLinks }: MovieCardProps) {
  const { isAdmin } = useAuth();
  const [failedImages, setFailedImages] = useState<ReadonlySet<string>>(() => new Set());
  const [watched, setWatched] = useState(isWatched);
  const [updating, setUpdating] = useState(false);
  const [watchedError, setWatchedError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [showDevicePicker, setShowDevicePicker] = useState(false);
  const [selectedDevice, setSelectedDevice] = useState<PlayDevice['id']>('web');
  const devicePickerRef = useRef<HTMLDivElement>(null);
  const deviceTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setWatched(isWatched);
    setExpanded(false);
    setShowMore(false);
    setWatchedError(null);
  }, [item.plexId, isWatched]);

  // Close device picker when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (devicePickerRef.current && !devicePickerRef.current.contains(event.target as Node)) {
        setShowDevicePicker(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Escape closes the picker and hands focus back to the button that opened it.
  useEffect(() => {
    if (!showDevicePicker) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setShowDevicePicker(false);
      deviceTriggerRef.current?.focus();
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [showDevicePicker]);

  const handlePlayOnDevice = useCallback((deviceId: PlayDevice['id']) => {
    if (!playLinks) return;

    const link = playLinks[deviceId];
    setSelectedDevice(deviceId);
    setShowDevicePicker(false);

    if (deviceId === 'web') {
      window.open(link, '_blank', 'noopener,noreferrer');
    } else {
      // For native apps, try the deep link
      const iframe = document.createElement('iframe');
      iframe.style.display = 'none';
      iframe.src = link;
      document.body.appendChild(iframe);

      // Fallback to web after a delay if app doesn't open
      setTimeout(() => {
        document.body.removeChild(iframe);
      }, 2000);
    }
  }, [playLinks]);

  const handlePlayButtonClick = useCallback(() => {
    if (!playLinks) return;
    handlePlayOnDevice(selectedDevice);
  }, [playLinks, selectedDevice, handlePlayOnDevice]);

  const handleWatchedToggle = async () => {
    setUpdating(true);
    setWatchedError(null);
    try {
      if (watched) {
        await watchedApi.markUnwatched(item.plexId);
        setWatched(false);
      } else {
        await watchedApi.markWatched(item.plexId, item.type as WatchedMediaType, item.title);
        setWatched(true);
      }
      onWatchedChange?.(!watched);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update watched status';
      setWatchedError(message);
      // Revert optimistic update on error
    } finally {
      setUpdating(false);
    }
  };

  const rating = tmdb?.voteAverage || item.rating;
  const runtime = tmdb?.runtime || (item.duration ? Math.round(item.duration / 60000) : null);
  const images = resolveItemImageUrls(item);
  // A Plex image can fail to load (server unreachable, item removed): fall back
  // from the backdrop to the poster, then to the placeholder.
  const usable = (url: string | null) => (url && !failedImages.has(url) ? url : null);
  const backdropUrl = usable(images.art);
  const posterUrl = usable(images.posterUrl);
  const TypeIcon = item.type === 'show' ? Tv : Film;
  const WatchedIcon = updating ? LoaderCircle : watched ? Check : Eye;
  const markImageFailed = (url: string) =>
    setFailedImages((failed) => new Set(failed).add(url));

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: EASE_OUT }}
      className="bg-decidarr-secondary rounded-2xl shadow-2xl max-w-3xl mx-auto"
    >
      {/* Backdrop/Poster */}
      <div className="curtain relative aspect-video rounded-t-2xl overflow-hidden bg-decidarr-well">
        {backdropUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- Plex images come from the cookie-authenticated /api/plex/image proxy, which the next/image optimizer cannot fetch
          <img
            src={backdropUrl}
            alt={item.title}
            className="w-full h-full object-cover"
            decoding="async"
            onError={() => markImageFailed(backdropUrl)}
          />
        ) : posterUrl ? (
          <div className="flex items-center justify-center h-full">
            {/* eslint-disable-next-line @next/next/no-img-element -- Plex images come from the cookie-authenticated /api/plex/image proxy, which the next/image optimizer cannot fetch */}
            <img
              src={posterUrl}
              alt={item.title}
              className="h-full object-contain"
              decoding="async"
              onError={() => markImageFailed(posterUrl)}
            />
          </div>
        ) : (
          <div className="flex items-center justify-center h-full" data-testid="no-artwork">
            <TypeIcon className="h-16 w-16 text-decidarr-text-muted" strokeWidth={1.25} aria-hidden="true" />
          </div>
        )}

        {/* Overlay gradient */}
        {backdropUrl && (
          <div className="absolute inset-0 bg-gradient-to-t from-decidarr-secondary via-transparent to-transparent" />
        )}

        {/* Rating badge */}
        {rating && (
          <div className="absolute top-3 right-3 sm:top-4 sm:right-4 bg-decidarr-dark/85 px-3 py-1 rounded-full flex items-center gap-1.5">
            <Star className="h-4 w-4 fill-current text-decidarr-primary" aria-hidden="true" />
            <span className="font-semibold tabular-nums">{rating.toFixed(1)}</span>
          </div>
        )}

        {item.overseerrStatus === 'partially_available' && (
          <div
            className="absolute top-3 left-3 sm:top-4 sm:left-4 bg-decidarr-dark/85 px-3 py-1.5 rounded-full text-xs font-medium text-decidarr-warning cursor-help"
            title="Some seasons or parts of this title are available in your library, but not everything."
          >
            Partially Available on Overseerr
          </div>
        )}
      </div>

      {/* Content */}
      <div className="px-4 pb-5 sm:px-6 sm:pb-6">
        <div className={`relative flex items-end gap-4 mb-4 ${backdropUrl && posterUrl ? '-mt-14 sm:-mt-24' : 'pt-4'}`}>
          {backdropUrl && posterUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- Plex images come from the cookie-authenticated /api/plex/image proxy, which the next/image optimizer cannot fetch
            <img
              src={posterUrl}
              alt=""
              className="w-24 sm:w-36 aspect-[2/3] flex-shrink-0 rounded-lg object-cover shadow-xl ring-1 ring-decidarr-text/10"
              decoding="async"
              onError={() => markImageFailed(posterUrl)}
            />
          )}
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold leading-tight [overflow-wrap:anywhere] text-balance">
              {item.title}
            </h2>
            {episode && (
              <p dir="auto" className="mt-1 text-decidarr-primary font-medium [overflow-wrap:anywhere]">
                {episodeName(episode)}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-decidarr-text-muted text-sm">
              {item.year && <span>{item.year}</span>}
              {runtime && <span>{formatRuntime(runtime)}</span>}
              {item.contentRating && (
                <span className="px-1.5 py-0.5 border border-decidarr-border rounded text-xs">
                  {displayContentRating(item.contentRating)}
                </span>
              )}
              {item.type === 'show' && item.seasonCount && (
                <span>{formatCount(item.seasonCount, 'season')}</span>
              )}
            </div>
          </div>
        </div>

        {/* Action buttons */}
        {(playLinks || isAdmin) && (
          <div className="flex flex-wrap items-center gap-2 mb-4">
            {playLinks && (
              <div className="relative flex flex-1 sm:flex-none" ref={devicePickerRef}>
                <button
                  onClick={handlePlayButtonClick}
                  className="btn btn-primary flex-1 sm:min-w-[9rem] !rounded-r-none"
                  title={`Play on ${PLAY_DEVICES.find((d) => d.id === selectedDevice)?.name}`}
                  aria-label="Play"
                >
                  <Play className="h-5 w-5 fill-current" aria-hidden="true" />
                  Play
                </button>
                <button
                  ref={deviceTriggerRef}
                  onClick={() => setShowDevicePicker(!showDevicePicker)}
                  aria-expanded={showDevicePicker}
                  className="btn btn-primary w-11 !px-0 !rounded-l-none border-l border-decidarr-on-primary/25"
                  title="Choose device"
                  aria-label="Choose playback device"
                >
                  <ChevronDown className="h-5 w-5" aria-hidden="true" />
                </button>

                {/* Device picker dropdown */}
                <AnimatePresence>
                  {showDevicePicker && (
                    <motion.div
                      initial={{ opacity: 0, y: -8, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -8, scale: 0.97, pointerEvents: 'none' }}
                      transition={{ duration: 0.18, ease: EASE_OUT }}
                      style={{ transformOrigin: 'top left' }}
                      className="absolute left-0 top-[calc(100%+0.5rem)] z-30 w-64 rounded-xl border border-decidarr-border bg-decidarr-surface shadow-2xl overflow-hidden"
                    >
                      <div className="p-2">
                        <p className="text-xs text-decidarr-text-muted px-3 py-1.5">Play on device</p>
                        {PLAY_DEVICES.map(({ id, name, icon: Icon, description }) => (
                          <button
                            key={id}
                            onClick={() => handlePlayOnDevice(id)}
                            className={`w-full flex items-center gap-3 px-3 py-2 min-h-[44px] rounded-lg text-left transition-colors ${
                              selectedDevice === id
                                ? 'bg-decidarr-primary/15 text-decidarr-primary'
                                : 'hover:bg-decidarr-text/10'
                            }`}
                          >
                            <Icon className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
                            <span className="min-w-0 flex-1">
                              <span className="block font-medium text-sm">{name}</span>
                              <span className="block text-xs text-decidarr-text-muted">{description}</span>
                            </span>
                            {selectedDevice === id && <Check className="h-4 w-4" aria-hidden="true" />}
                          </button>
                        ))}
                      </div>
                      {!playLinks.machineId && (
                        <p className="flex gap-2 px-3 py-2 text-xs bg-decidarr-warning/10 text-decidarr-warning">
                          <TriangleAlert className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                          Server ID not found. Some links may not work correctly.
                        </p>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
            {isAdmin && (
              <button
                onClick={handleWatchedToggle}
                disabled={updating}
                aria-label={watched ? 'Mark as unwatched' : 'Mark as watched'}
                className={`btn btn-secondary !px-4 whitespace-nowrap flex-1 sm:flex-none ${watched ? 'text-decidarr-success' : ''}`}
                title={watched ? 'Mark as unwatched' : 'Mark as watched'}
              >
                <WatchedIcon className={`h-5 w-5 ${updating ? 'animate-spin' : ''}`} aria-hidden="true" />
                {watched ? 'Watched' : 'Mark watched'}
              </button>
            )}
          </div>
        )}

        {watchedError && (
          <p className="text-decidarr-error text-sm mb-2" role="alert">
            {watchedError}
          </p>
        )}

        {/* On a phone the pick fits one screen: the rest waits under More. */}
        <div className={`${showMore ? '' : 'max-lg:hidden'}`}>
        {/* Tagline */}
        {(tmdb?.tagline || item.tagline) && (
          <p className="text-decidarr-text-muted italic mb-3">
            &quot;{tmdb?.tagline || item.tagline}&quot;
          </p>
        )}

        {/* Genres */}
        {item.genres && item.genres.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mb-4">
            {item.genres.map((genre) => (
              <span key={genre} className="px-2.5 py-1 bg-decidarr-well rounded-full text-xs text-decidarr-text-muted">
                {genre}
              </span>
            ))}
          </div>
        )}

        </div>

        {/* Summary */}
        <div className="relative">
          <p
            className={`max-w-[68ch] text-sm sm:text-base leading-relaxed whitespace-pre-line ${!expanded && 'line-clamp-3'}`}
          >
            {item.summary || tmdb?.overview || 'No description available.'}
          </p>
          {((item.summary?.length || 0) > 200 || (tmdb?.overview?.length || 0) > 200) && (
            <button
              onClick={() => setExpanded(!expanded)}
              className="text-decidarr-primary text-sm mt-1 hover:underline"
            >
              {expanded ? 'Show less' : 'Read more'}
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowMore(!showMore)}
          aria-expanded={showMore}
          className="mt-3 text-sm font-medium text-decidarr-primary lg:hidden"
        >
          {showMore ? 'Less' : 'More'}
        </button>

        <div className={`${showMore ? '' : 'max-lg:hidden'}`}>
        {/* Cast and crew */}
        {((item.directors?.length || 0) > 0 || (item.actors?.length || 0) > 0) && (
          <div className="mt-4 pt-4 border-t border-decidarr-border">
            {item.directors && item.directors.length > 0 && (
              <p className="text-sm text-decidarr-text-muted">
                <span className="text-decidarr-text-muted">Director:</span> {item.directors.join(', ')}
              </p>
            )}
            {item.actors && item.actors.length > 0 && (
              <p className="text-sm text-decidarr-text-muted mt-1">
                <span className="text-decidarr-text-muted">Starring:</span> {item.actors.slice(0, MAX_CAST).join(', ')}
                {item.actors.length > MAX_CAST && ` and ${formatNumber(item.actors.length - MAX_CAST)} more`}
              </p>
            )}
          </div>
        )}

        {/* Studio */}
        {item.studio && <p className="text-xs text-decidarr-text-muted mt-3">{item.studio}</p>}
        </div>
      </div>
    </motion.div>
  );
}
