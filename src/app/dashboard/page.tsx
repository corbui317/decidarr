'use client';

import { useState, useCallback, useEffect, useEffectEvent, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  watchedApi,
  SpinHistoryEntry,
} from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { usePreferences } from '@/context/PreferencesContext';
import Header from '@/components/Header';
import SpinControls from '@/components/SpinControls';
import SpinAnimationPlayer from '@/components/SpinAnimationPlayer';
import MovieCard from '@/components/MovieCard';
import LibrarySelector from '@/components/LibrarySelector';
import FilterPanel from '@/components/FilterPanel';
import LoadingScreen from '@/components/LoadingScreen';
import PhoneSheet from '@/components/PhoneSheet';
import SetupSummary from '@/components/SetupSummary';
import IdleMachine from '@/components/IdleMachine';
import RecentSpins, { historyFiltersToFilters } from '@/components/RecentSpins';
import { PlexItem, resolveAnimationStyle, type ResolvedAnimationStyle } from '@/components/animations';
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
import { readRememberedSetup, writeRememberedSetup } from '@/lib/remembered-setup';
import { useIsPhone } from '@/hooks/useIsPhone';

export default function Dashboard() {
  const { isAuthenticated, loading: authLoading, unreachable, logout } = useAuth();
  const router = useRouter();

  // This device's last choice: the libraries, media type and filters come back as they were left.
  const [remembered] = useState(readRememberedSetup);
  const [selectedLibraries, setSelectedLibraries] = useState<string[]>(remembered?.libraries ?? []);
  const [mediaType, setMediaType] = useState<MediaType>(remembered?.mediaType ?? 'movie');
  const [filters, setFilters] = useState<Filters>(remembered?.filters ?? DEFAULT_FILTERS);
  const phone = useIsPhone();
  const [setupOpen, setSetupOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  const [tvSelectionMode, setTvSelectionMode] = useState<TvSelectionMode>('show');
  const { preferences } = usePreferences();
  const animationStyle = preferences?.animationStyle ?? 'slots';
  const animationSpeed = preferences?.animationSpeed ?? 'normal';
  // The machine on show before the spin is the one the spin runs. Random picks anew after each spin.
  const [idleVariant, setIdleVariant] = useState<ResolvedAnimationStyle>(() => resolveAnimationStyle(animationStyle));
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
    spinId,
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
    // Only a phone shows the machine beforehand; elsewhere Random picks when the spin starts.
    variant: phone ? idleVariant : undefined,
    onHistoryRecorded: () => setHistoryRefreshKey((k) => k + 1),
  });

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.replace('/');
    }
  }, [isAuthenticated, authLoading, router]);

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

  // Saved choices are where the dashboard starts: it can be changed here without saving, until
  // the saved value itself changes.
  const applyDefaultMediaType = useEffectEvent((type: MediaType) => {
    if (type !== mediaType) handleMediaTypeChange(type);
  });
  const savedMediaType = preferences?.defaultMediaType;
  // With a remembered setup the saved default is not applied at first, only when it changes.
  const seenDefault = useRef<string | null>(remembered ? 'pending' : null);
  useEffect(() => {
    if (!savedMediaType) return;
    if (seenDefault.current === 'pending') {
      seenDefault.current = savedMediaType;
      return;
    }
    if (seenDefault.current === savedMediaType) return;
    seenDefault.current = savedMediaType;
    applyDefaultMediaType(savedMediaType);
  }, [savedMediaType]);

  useEffect(() => {
    writeRememberedSetup({ libraries: selectedLibraries, mediaType, filters });
  }, [selectedLibraries, mediaType, filters]);

  useEffect(() => {
    if (phase === 'idle' || phase === 'result') setIdleVariant(resolveAnimationStyle(animationStyle));
  }, [animationStyle, phase]);
  // Any save puts the saved TV mode back, over one restored from spin history.
  useEffect(() => {
    if (preferences) setTvSelectionMode(preferences.tvSelectionMode ?? 'show');
  }, [preferences]);

  // The machine and the pick start at the top of the page, whatever the setup was scrolled to.
  const onStage = phase === 'animating' || (phase === 'result' && result !== null);
  useEffect(() => {
    if (onStage) window.scrollTo({ top: 0 });
  }, [onStage]);

  const noLibrary = selectedLibraries.length === 0;
  const spinDisabled = noLibrary || loadingPoolCount || poolCount === 0;
  // On a phone with nothing chosen, SPIN takes you to the libraries instead of staying dead.
  const spinOpensSetup = noLibrary && phone;
  const summaryProblem =
    poolCount === 0 ? (totalItems === 0 ? 'The selected library has no titles' : 'No items match your filters') : undefined;

  if (authLoading) {
    return <LoadingScreen unreachable={unreachable} />;
  }

  if (!isAuthenticated) {
    return null;
  }

  // Right after Sign-in they are still on their way. Waiting keeps them from arriving late and
  // clearing what the person has already chosen.
  if (!preferences) {
    return <LoadingScreen unreachable={unreachable} />;
  }

  return (
    <div className="min-h-dvh stage lg:bg-none">
      <Header onOpenHistory={() => setHistoryOpen(true)} hiddenOnPhone={phase === 'animating'} />
      <div className="min-h-dvh pb-[calc(9rem+env(safe-area-inset-bottom,0px))] lg:pb-8">
        <div className="max-w-7xl mx-auto px-4 py-4 sm:py-6">
          {/* On a phone the actions live in a bar at the bottom (.dock), and setup steps aside while
              the machine runs and the pick is shown. It is hidden, not unmounted, so it keeps its state. */}
          <div className="grid grid-cols-1 lg:grid-cols-3 lg:grid-rows-[auto_1fr] gap-x-6 gap-y-4">
            <div className="max-lg:contents lg:col-start-1 lg:row-start-1 lg:space-y-4">
              <PhoneSheet open={setupOpen} onClose={() => setSetupOpen(false)} title="Setup">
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
                <button type="button" onClick={() => setSetupOpen(false)} className="btn btn-primary w-full lg:hidden">
                  Done
                </button>
              </PhoneSheet>
            </div>

            {/* relative: popLayout takes the leaving view out of the flow, positioned against this box. */}
            <div className="relative lg:col-start-2 lg:col-span-2 lg:row-start-1 lg:row-span-2">
              {/* popLayout, not wait: the next view appears at once (Skip, Spin Again, Back to Machine)
                  and the leaving one fades out beside it instead of holding the new one back. */}
              <AnimatePresence mode="popLayout">
                {phase === 'result' && result ? (
                  <motion.div
                    key="result"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0, pointerEvents: 'none', transition: { duration: 0.15 } }}
                    className="space-y-4 lg:space-y-6"
                  >
                    <div className="relative flex min-h-[44px] items-center justify-center">
                      <button
                        type="button"
                        onClick={resetResult}
                        aria-label="Back to Machine"
                        className="btn btn-ghost absolute left-0 w-11 !px-0 lg:hidden"
                      >
                        <ArrowLeft className="h-5 w-5" aria-hidden="true" />
                      </button>
                      <p role="status" className="text-center text-decidarr-text-muted">
                        Your fate has been decided!
                      </p>
                    </div>

                    <MovieCard
                      item={result.selection}
                      episode={result.episode}
                      tmdb={result.selection.tmdb ?? undefined}
                      isWatched={resultWatched ?? false}
                      onWatchedChange={setResultWatched}
                      playLinks={result.playLinks}
                    />

                    <div className="dock flex justify-center gap-3">
                      <button
                        onClick={handleSpinAgain}
                        className="btn btn-primary flex-1 !px-3 lg:flex-none lg:!px-5"
                      >
                        Spin Again
                      </button>
                      <button
                        onClick={resetResult}
                        className="btn btn-secondary max-lg:hidden lg:!px-5"
                      >
                        Back to Machine
                      </button>
                    </div>
                  </motion.div>
                ) : phase === 'animating' && pendingResult ? (
                  <motion.div
                    // One key per spin: a spin started while the last machine is still fading out gets a
                    // fresh machine, not that finished one, which never completes.
                    key={`animating-${spinId}`}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0, pointerEvents: 'none', transition: { duration: 0.15 } }}
                    className="stage fixed inset-0 z-40 flex flex-col items-center justify-center px-4 pt-[env(safe-area-inset-top,0px)] lg:static lg:z-auto lg:min-h-[max(36rem,calc(100dvh-8rem))] lg:rounded-2xl lg:border lg:border-decidarr-border lg:px-0 lg:pt-0"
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
                    className="lg:min-h-[max(36rem,calc(100dvh-8rem))] lg:rounded-2xl lg:border lg:border-decidarr-border lg:stage lg:flex lg:flex-col lg:items-center lg:justify-center"
                  >
                    {/* The machine on show, standing still: a phone has room for it above the dock. */}
                    {phone && (
                      <div className="flex min-h-[calc(100dvh-15rem)] items-center justify-center">
                        <IdleMachine variant={idleVariant} speed={animationSpeed} />
                      </div>
                    )}
                    <div className="dock flex flex-col items-center justify-center lg:static lg:z-auto lg:border-0 lg:bg-transparent lg:p-0">
                    <SetupSummary
                      libraryCount={selectedLibraries.length}
                      mediaType={mediaType}
                      filters={filters}
                      poolCount={poolCount}
                      loading={loadingPoolCount}
                      problem={summaryProblem}
                      onOpen={() => setSetupOpen(true)}
                    />
                    <SpinControls
                      onSpin={spinOpensSetup ? () => setSetupOpen(true) : handleSpin}
                      loading={phase === 'loading'}
                      disabled={(spinDisabled && !spinOpensSetup) || phase === 'loading'}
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
                    </div>

                    <AnimatePresence>
                      {error && (
                        <motion.div
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0 }}
                          className="mt-3 lg:mt-6 bg-decidarr-error/10 border border-decidarr-error/40
                                 rounded-[10px] p-4 max-w-md text-center"
                        >
                          <p className="text-decidarr-error">{error}</p>
                          {signInRequired && (
                            <button
                              onClick={logout}
                              className="btn btn-primary block mx-auto mt-3"
                            >
                              Sign in again
                            </button>
                          )}
                          <button
                            onClick={() => setError(null)}
                            className="btn btn-ghost mt-2 text-sm"
                          >
                            Dismiss
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="max-lg:contents lg:col-start-1 lg:row-start-2 lg:space-y-4">
              <PhoneSheet open={historyOpen} onClose={() => setHistoryOpen(false)} title="Recent Spins">
                <RecentSpins
                  refreshKey={historyRefreshKey}
                  onReapply={(entry) => {
                    setHistoryOpen(false);
                    handleReapplyHistory(entry);
                  }}
                  onRevisit={(entry) => {
                    setHistoryOpen(false);
                    handleRevisitHistory(entry);
                  }}
                />
              </PhoneSheet>

              {/* After Recent Spins: it first appears with the first spin result, and anything above it would be pushed down. */}
              {stats && (
                <div className="card max-lg:hidden">
                  <h3 className="font-semibold mb-2">Pool Stats</h3>
                  <p className="text-sm text-decidarr-text-muted">
                    <span className="font-bold text-decidarr-text">{formatNumber(stats.totalMatches)}</span>{' '}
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
