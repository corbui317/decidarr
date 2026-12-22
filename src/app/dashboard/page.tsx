'use client';

import { useState, useCallback, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import {
  authApi,
  watchedApi,
  SpinHistoryEntry,
  AnimationStyle,
  AnimationSpeed,
} from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import Header from '@/components/Header';
import SpinControls from '@/components/SpinControls';
import SpinAnimationPlayer from '@/components/SpinAnimationPlayer';
import MovieCard from '@/components/MovieCard';
import LibrarySelector from '@/components/LibrarySelector';
import FilterPanel from '@/components/FilterPanel';
import LoadingSpinner from '@/components/LoadingSpinner';
import RecentSpins, { historyFiltersToFilters } from '@/components/RecentSpins';
import { PlexItem } from '@/components/animations';
import {
  Filters,
  DEFAULT_FILTERS,
  type SelectionResultResponse,
  type MediaType,
  type TvSelectionMode,
} from '@decidarr/api-contracts';
import { usePoolCount } from '@/hooks/usePoolCount';
import { useSpinFlow } from '@/hooks/useSpinFlow';
import { formatNumber, pluralNoun } from '@/lib/format';

export default function Dashboard() {
  const { isAuthenticated, loading: authLoading, logout } = useAuth();
  const router = useRouter();

  const [selectedLibraries, setSelectedLibraries] = useState<string[]>([]);
  const [mediaType, setMediaType] = useState<MediaType>('movie');
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  const [tvSelectionMode, setTvSelectionMode] = useState<TvSelectionMode>('show');
  const [animationStyle, setAnimationStyle] = useState<AnimationStyle>('slots');
  const [animationSpeed, setAnimationSpeed] = useState<AnimationSpeed>('normal');
  const [resultWatched, setResultWatched] = useState<boolean | null>(null);

  const {
    poolCount,
    totalItems,
    emptyReason,
    dataStats,
    overseerrWarning,
    loadingPoolCount,
  } = usePoolCount(selectedLibraries, mediaType, filters);

  const {
    phase,
    pendingResult,
    activeVariant,
    result,
    error,
    signInRequired,
    stats,
    setError,
    handleSpin,
    handleAnimationComplete,
    handleSpinAgain,
    resetResult,
    showHistoryResult,
  } = useSpinFlow({
    selectedLibraries,
    mediaType,
    filters,
    tvSelectionMode,
    animationStyle,
    onHistoryRecorded: () => setHistoryRefreshKey((k) => k + 1),
  });

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.replace('/');
    }
  }, [isAuthenticated, authLoading, router]);

  useEffect(() => {
    if (!isAuthenticated) return;
    authApi
      .getCurrentUser()
      .then(({ preferences }) => {
        setAnimationStyle(preferences.animationStyle ?? 'slots');
        setAnimationSpeed(preferences.animationSpeed ?? 'normal');
        setTvSelectionMode(preferences.tvSelectionMode ?? 'show');
        if (preferences.defaultMediaType) {
          setMediaType(preferences.defaultMediaType);
        }
      })
      .catch(() => {});
  }, [isAuthenticated]);

  useEffect(() => {
    const handlePreferencesUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{
        animationStyle?: AnimationStyle;
        animationSpeed?: AnimationSpeed;
        tvSelectionMode?: TvSelectionMode;
      }>).detail;

      if (detail?.animationStyle) {
        setAnimationStyle(detail.animationStyle);
      }
      if (detail?.animationSpeed) {
        setAnimationSpeed(detail.animationSpeed);
      }
      if (detail?.tvSelectionMode) {
        setTvSelectionMode(detail.tvSelectionMode);
      }
    };

    window.addEventListener('decidarr:preferences-updated', handlePreferencesUpdated);
    return () => window.removeEventListener('decidarr:preferences-updated', handlePreferencesUpdated);
  }, []);

  useEffect(() => {
    const plexId = result?.selection.plexId;
    if (!plexId) {
      setResultWatched(null);
      return;
    }

    let cancelled = false;
    setResultWatched(null);

    watchedApi
      .getStatus(plexId)
      .then(({ watched }) => {
        if (!cancelled) setResultWatched(watched);
      })
      .catch(() => {
        if (!cancelled) setResultWatched(false);
      });

    return () => {
      cancelled = true;
    };
  }, [result?.selection.plexId]);

  const handleReapplyHistory = useCallback((entry: SpinHistoryEntry) => {
    if (entry.libraryIds?.length) {
      setSelectedLibraries(entry.libraryIds);
    }
    if (entry.mediaType === 'movie' || entry.mediaType === 'show' || entry.mediaType === 'episode') {
      setMediaType(entry.mediaType === 'episode' ? 'show' : entry.mediaType);
    }
    if (entry.tvSelectionMode) {
      setTvSelectionMode(entry.tvSelectionMode);
    }
    const restoredFilters = historyFiltersToFilters(entry.filtersSnapshot);
    if (restoredFilters) {
      setFilters(restoredFilters);
    }
    resetResult();
  }, [resetResult]);

  const handleRevisitHistory = useCallback((entry: SpinHistoryEntry) => {
    const historyResult: SelectionResultResponse = {
      selection: {
        plexId: entry.plexId,
        title: entry.title,
        type: entry.mediaType,
        year: entry.year,
        posterUrl: entry.posterUrl,
        thumbPath: entry.thumbPath,
      },
      episode: entry.episode,
      playLinks: null,
      stats: { totalMatches: entry.poolSizeAtSpin ?? 0 },
    };
    showHistoryResult(historyResult);
  }, [showHistoryResult]);

  const handleMediaTypeChange = useCallback((type: MediaType) => {
    setMediaType(type);
    setSelectedLibraries([]);
    resetResult();
    setFilters(DEFAULT_FILTERS);
  }, [resetResult]);

  const spinDisabled =
    selectedLibraries.length === 0 || loadingPoolCount || poolCount === 0;

  if (authLoading) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-decidarr-dark">
        <LoadingSpinner size="lg" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return null;
  }

  return (
    <div className="min-h-dvh bg-decidarr-dark">
      <Header />
      <div className="min-h-dvh pb-[calc(2rem+env(safe-area-inset-bottom,0px))]">
        <div className="max-w-7xl mx-auto px-4 py-4 sm:py-6">
          {/* DOM order is the mobile order: setup, then the spin area, then history. On a phone the
              spin area sits right under the filters, so the history list growing never pushes it. */}
          <div className="grid grid-cols-1 lg:grid-cols-3 lg:grid-rows-[auto_1fr] gap-x-6 gap-y-4">
            <div className="lg:col-start-1 lg:row-start-1 space-y-4">
              <LibrarySelector
                selectedLibraries={selectedLibraries}
                onSelect={setSelectedLibraries}
                mediaType={mediaType}
                onMediaTypeChange={handleMediaTypeChange}
              />

              <FilterPanel
                libraryIds={selectedLibraries}
                filters={filters}
                onFiltersChange={setFilters}
                poolCount={poolCount}
                totalItems={totalItems}
                emptyReason={emptyReason}
                dataStats={dataStats}
                loadingPoolCount={loadingPoolCount}
                overseerrWarning={overseerrWarning}
              />
            </div>

            {/* relative: popLayout takes the leaving view out of the flow, positioned against this box. */}
            <div className="relative mt-2 lg:mt-0 lg:col-start-2 lg:col-span-2 lg:row-start-1 lg:row-span-2">
              {/* popLayout, not wait: the next view appears at once (Skip, Spin Again, Back to Machine)
                  and the leaving one fades out beside it instead of holding the new one back. */}
              <AnimatePresence mode="popLayout">
                {phase === 'result' && result ? (
                  <motion.div
                    key="result"
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -20, pointerEvents: 'none', transition: { duration: 0.15 } }}
                    className="space-y-6"
                  >
                    <div className="text-center">
                      <motion.div
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ type: 'spring', duration: 0.5, bounce: 0.3 }}
                        className="text-4xl mb-2"
                      >
                        🎉
                      </motion.div>
                      <h2 className="text-xl font-semibold text-white">
                        Your fate has been decided!
                      </h2>
                    </div>

                    <MovieCard
                      item={result.selection}
                      episode={result.episode}
                      tmdb={result.selection.tmdb ?? undefined}
                      isWatched={resultWatched ?? false}
                      onWatchedChange={setResultWatched}
                      playLinks={result.playLinks}
                    />

                    <div className="flex flex-col sm:flex-row justify-center gap-3 sm:gap-4 w-full max-w-md sm:max-w-none mx-auto">
                      <button
                        onClick={handleSpinAgain}
                        className="touch-target px-6 py-3 bg-decidarr-primary text-decidarr-dark
                               font-semibold rounded-lg hover:bg-decidarr-accent
                               transition-colors flex items-center justify-center"
                      >
                        Spin Again
                      </button>
                      <button
                        onClick={resetResult}
                        className="touch-target px-6 py-3 bg-decidarr-secondary text-white
                               font-semibold rounded-lg hover:bg-white/10
                               transition-colors border border-gray-700
                               flex items-center justify-center"
                      >
                        Back to Machine
                      </button>
                    </div>
                  </motion.div>
                ) : phase === 'animating' && pendingResult ? (
                  <motion.div
                    key="animating"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0, pointerEvents: 'none', transition: { duration: 0.15 } }}
                    className="flex flex-col items-center justify-center min-h-[min(500px,70dvh)]"
                  >
                    <SpinAnimationPlayer
                      variant={activeVariant}
                      result={pendingResult.selection as PlexItem}
                      speed={animationSpeed}
                      otherTitles={pendingResult.otherTitles}
                      onComplete={handleAnimationComplete}
                    />
                  </motion.div>
                ) : (
                  <motion.div
                    key="controls"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0, pointerEvents: 'none', transition: { duration: 0.15 } }}
                    className="flex flex-col items-center justify-center min-h-[min(500px,70dvh)]"
                  >
                    <SpinControls
                      onSpin={handleSpin}
                      loading={phase === 'loading'}
                      disabled={spinDisabled || phase === 'loading'}
                      disabledReason={
                        selectedLibraries.length === 0
                          ? 'no_library'
                          : loadingPoolCount
                            ? 'loading'
                            : poolCount === 0
                              ? totalItems === 0
                                ? 'empty_library'
                                : 'empty_pool'
                              : undefined
                      }
                      poolCount={poolCount}
                    />

                    <AnimatePresence>
                      {error && (
                        <motion.div
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0 }}
                          className="mt-6 bg-decidarr-error/20 border border-decidarr-error
                                 rounded-lg p-4 max-w-md text-center"
                        >
                          <p className="text-decidarr-error">{error}</p>
                          {signInRequired && (
                            <button
                              onClick={logout}
                              className="block mx-auto mt-3 px-4 py-2 bg-decidarr-primary text-decidarr-dark font-medium rounded-lg hover:opacity-90 transition-opacity"
                            >
                              Sign in again
                            </button>
                          )}
                          <button
                            onClick={() => setError(null)}
                            className="mt-2 text-sm text-gray-400 hover:text-white"
                          >
                            Dismiss
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {/* Always present so the hint appearing does not re-center the SPIN button. */}
                    <div className="mt-6 min-h-[3rem] max-w-md text-center text-gray-400">
                      {selectedLibraries.length > 0 && phase === 'idle' && !error && poolCount !== 0 && (
                        <p>
                          {selectedLibraries.length}{' '}
                          {selectedLibraries.length === 1 ? 'library' : 'libraries'} selected. Hit{' '}
                          <span className="text-decidarr-primary font-semibold">SPIN</span> and let
                          fate decide what you watch!
                        </p>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="lg:col-start-1 lg:row-start-2 space-y-4">
              <RecentSpins
                refreshKey={historyRefreshKey}
                onReapply={handleReapplyHistory}
                onRevisit={handleRevisitHistory}
              />

              {/* After Recent Spins: it first appears with the first spin result, and anything above it would be pushed down. */}
              {stats && (
                <div className="bg-decidarr-secondary rounded-xl p-4">
                  <h3 className="text-sm font-medium text-gray-400 mb-2">Pool Stats</h3>
                  <p className="text-white">
                    <span className="text-decidarr-primary font-bold">{formatNumber(stats.totalMatches)}</span>{' '}
                    matching {pluralNoun(stats.totalMatches, 'item')}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
