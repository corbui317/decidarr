'use client';

import { useState, useCallback, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { episodeName, type Episode } from '@decidarr/api-contracts';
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
  icon: string;
  description: string;
}

const MAX_CAST = 5;

const PLAY_DEVICES: PlayDevice[] = [
  { id: 'web', name: 'Plex Web', icon: '🌐', description: 'Open in browser' },
  { id: 'app', name: 'Desktop App', icon: '💻', description: 'macOS / Windows' },
  { id: 'ios', name: 'Apple TV / iOS', icon: '📱', description: 'iPhone, iPad, Apple TV' },
  { id: 'android', name: 'Android / Shield', icon: '📺', description: 'Android TV, NVIDIA Shield' },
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
  const [showDevicePicker, setShowDevicePicker] = useState(false);
  const [selectedDevice, setSelectedDevice] = useState<PlayDevice['id']>('web');
  const devicePickerRef = useRef<HTMLDivElement>(null);
  const deviceTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setWatched(isWatched);
    setExpanded(false);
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
  const markImageFailed = (url: string) =>
    setFailedImages((failed) => new Set(failed).add(url));

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      className="bg-decidarr-secondary rounded-2xl overflow-hidden shadow-2xl max-w-2xl mx-auto"
    >
      {/* Backdrop/Poster */}
      <div className="relative aspect-video bg-decidarr-dark">
        {backdropUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- Plex images come from the cookie-authenticated /api/plex/image proxy, which the next/image optimizer cannot fetch
          <img
            src={backdropUrl}
            alt={item.title}
            className="w-full h-full object-cover"
            loading="lazy"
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
              loading="lazy"
              decoding="async"
              onError={() => markImageFailed(posterUrl)}
            />
          </div>
        ) : (
          <div className="flex items-center justify-center h-full text-6xl">
            {item.type === 'show' ? '📺' : '🎬'}
          </div>
        )}

        {/* Overlay gradient */}
        <div className="absolute inset-0 bg-gradient-to-t from-decidarr-secondary via-transparent to-transparent" />

        {/* Rating badge */}
        {rating && (
          <div
            className="absolute top-4 right-4 bg-decidarr-dark/80 backdrop-blur
                        px-3 py-1 rounded-full flex items-center gap-1"
          >
            <span className="text-yellow-400">★</span>
            <span className="text-white font-semibold">{rating.toFixed(1)}</span>
          </div>
        )}

        {item.overseerrStatus === 'partially_available' && (
          <div
            className="absolute top-4 left-4 bg-amber-600/90 backdrop-blur px-3 py-1 rounded-full text-xs font-medium text-white cursor-help"
            title="Some seasons or parts of this title are available in your library, but not everything."
          >
            Partially Available on Overseerr
          </div>
        )}
      </div>

      {/* Content */}
      <div className="p-4 sm:p-6">
        {/* Title and year */}
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4 mb-4">
          <div className="min-w-0">
            <h2 className="text-xl sm:text-2xl font-bold text-white break-words">{item.title}</h2>
            {episode && (
              <p dir="auto" className="mt-1 text-decidarr-primary font-medium [overflow-wrap:anywhere]">
                {episodeName(episode)}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-gray-400 text-sm">
              {item.year && <span>{item.year}</span>}
              {runtime && <span>{formatRuntime(runtime)}</span>}
              {item.contentRating && (
                <span className="px-2 py-0.5 border border-gray-600 rounded text-xs">
                  {displayContentRating(item.contentRating)}
                </span>
              )}
              {item.type === 'show' && item.seasonCount && (
                <span>{formatCount(item.seasonCount, 'season')}</span>
              )}
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-2 flex-shrink-0 self-start sm:self-auto">
            {playLinks && (
              <div className="relative" ref={devicePickerRef}>
                {/* Play button with dropdown */}
                <div className="flex">
                  <button
                    onClick={handlePlayButtonClick}
                    className="touch-target w-12 rounded-l-full flex items-center justify-center
                              bg-decidarr-primary text-white hover:bg-decidarr-accent
                              transition-colors shadow-lg"
                    title={`Play on ${PLAY_DEVICES.find(d => d.id === selectedDevice)?.name}`}
                    aria-label="Play"
                  >
                    <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  </button>
                  <button
                    ref={deviceTriggerRef}
                    onClick={() => setShowDevicePicker(!showDevicePicker)}
                    aria-expanded={showDevicePicker}
                    className="touch-target w-11 rounded-r-full flex items-center justify-center
                              bg-decidarr-primary text-white hover:bg-decidarr-accent
                              transition-colors shadow-lg border-l border-black/20"
                    title="Choose device"
                    aria-label="Choose playback device"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>
                </div>

                {/* Device picker dropdown */}
                <AnimatePresence>
                  {showDevicePicker && (
                    <motion.div
                      initial={{ opacity: 0, y: -10, scale: 0.95 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -10, scale: 0.95, pointerEvents: 'none' }}
                      transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
                      style={{ transformOrigin: 'top right' }}
                      className="absolute right-0 top-14 z-50 w-56 bg-decidarr-dark
                                rounded-xl shadow-2xl border border-gray-700 overflow-hidden"
                    >
                      <div className="p-2">
                        <p className="text-xs text-gray-500 uppercase tracking-wide px-2 py-1 mb-1">
                          Play on device
                        </p>
                        {PLAY_DEVICES.map((device) => (
                          <button
                            key={device.id}
                            onClick={() => handlePlayOnDevice(device.id)}
                            className={`w-full flex items-center gap-3 px-3 py-2 min-h-[44px] rounded-lg
                                      text-left transition-colors ${
                                        selectedDevice === device.id
                                          ? 'bg-decidarr-primary/20 text-decidarr-primary'
                                          : 'text-white hover:bg-gray-700'
                                      }`}
                          >
                            <span className="text-xl">{device.icon}</span>
                            <div>
                              <p className="font-medium text-sm">{device.name}</p>
                              <p className="text-xs text-gray-400">{device.description}</p>
                            </div>
                            {selectedDevice === device.id && (
                              <span className="ml-auto text-decidarr-primary">✓</span>
                            )}
                          </button>
                        ))}
                      </div>
                      {!playLinks.machineId && (
                        <div className="px-3 py-2 bg-yellow-900/30 border-t border-yellow-800/50">
                          <p className="text-xs text-yellow-400">
                            ⚠️ Server ID not found. Some links may not work correctly.
                          </p>
                        </div>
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
                className={`touch-target w-12 h-12 rounded-full flex items-center justify-center
                          transition-colors ${
                            watched
                              ? 'bg-decidarr-success text-white'
                              : 'bg-decidarr-dark text-gray-400 hover:text-white'
                          } ${updating ? 'opacity-50' : ''}`}
                title={watched ? 'Mark as unwatched' : 'Mark as watched'}
              >
                {updating ? <span className="animate-spin">⏳</span> : watched ? '✓' : '👁'}
              </button>
            )}
          </div>
        </div>

        {watchedError && (
          <p className="text-red-400 text-sm mb-2" role="alert">
            {watchedError}
          </p>
        )}

        {/* Tagline */}
        {(tmdb?.tagline || item.tagline) && (
          <p className="text-decidarr-primary italic mb-3">
            &quot;{tmdb?.tagline || item.tagline}&quot;
          </p>
        )}

        {/* Genres */}
        {item.genres && item.genres.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-4">
            {item.genres.map((genre) => (
              <span
                key={genre}
                className="px-3 py-1 bg-decidarr-dark rounded-full text-xs text-gray-300"
              >
                {genre}
              </span>
            ))}
          </div>
        )}

        {/* Summary */}
        <div className="relative">
          <p
            className={`text-gray-300 text-sm leading-relaxed whitespace-pre-line ${!expanded && 'line-clamp-3'}`}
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

        {/* Cast and crew */}
        {((item.directors?.length || 0) > 0 || (item.actors?.length || 0) > 0) && (
          <div className="mt-4 pt-4 border-t border-gray-700">
            {item.directors && item.directors.length > 0 && (
              <p className="text-sm text-gray-400">
                <span className="text-gray-500">Director:</span> {item.directors.join(', ')}
              </p>
            )}
            {item.actors && item.actors.length > 0 && (
              <p className="text-sm text-gray-400 mt-1">
                <span className="text-gray-500">Starring:</span> {item.actors.slice(0, MAX_CAST).join(', ')}
                {item.actors.length > MAX_CAST && ` and ${formatNumber(item.actors.length - MAX_CAST)} more`}
              </p>
            )}
          </div>
        )}

        {/* Studio */}
        {item.studio && <p className="text-xs text-gray-500 mt-3">{item.studio}</p>}
      </div>
    </motion.div>
  );
}
