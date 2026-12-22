'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { libraryApi, isAuthError } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import LoadingSpinner from './LoadingSpinner';
import type { MediaType } from '@decidarr/api-contracts';

interface Section {
  id: string;
  title: string;
  type: string;
}

interface SyncError {
  message: string;
  /** Plex refused the token: only signing in again helps. */
  signIn: boolean;
}

interface LibrarySelectorProps {
  selectedLibraries: string[];
  onSelect: (libraries: string[]) => void;
  mediaType: MediaType;
  onMediaTypeChange: (type: MediaType) => void;
}

export default function LibrarySelector({
  selectedLibraries,
  onSelect,
  mediaType,
  onMediaTypeChange,
}: LibrarySelectorProps) {
  const [sections, setSections] = useState<Section[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isAuthErrorState, setIsAuthErrorState] = useState(false);
  // Syncs in flight per library: the row can be toggled again while one runs, so more than one can overlap.
  const [syncCounts, setSyncCounts] = useState<Record<string, number>>({});

  const [syncErrors, setSyncErrors] = useState<Record<string, SyncError | undefined>>({});
  // Only the latest sync of a library decides its message: an older one may still be in flight.
  const latestSync = useRef<Record<string, number>>({});

  const loadSections = useCallback(async () => {
    setLoading(true);
    setError(null);
    setIsAuthErrorState(false);
    
    try {
      const data = await libraryApi.getSections();
      setSections(data.sections as Section[]);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load libraries';
      // Error already set in loadError state
      setError(message);
      
      // Check if this is an auth error
      if (isAuthError(err)) {
        setIsAuthErrorState(true);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSections();
  }, [loadSections]);

  // Ends the session first: the sign-in screen only shows once the old session is gone.
  const { logout } = useAuth();

  const filteredSections = sections.filter((s) => s.type === mediaType);

  const handleToggle = (sectionId: string) => {
    const isSelected = selectedLibraries.includes(sectionId);
    setSyncErrors((prev) => ({ ...prev, [sectionId]: undefined }));
    if (isSelected) {
      onSelect(selectedLibraries.filter((id) => id !== sectionId));
    } else {
      onSelect([...selectedLibraries, sectionId]);
      syncLibrary(sectionId);
    }
  };

  const syncLibrary = async (sectionId: string, forceRefresh = false) => {
    setSyncCounts((prev) => ({ ...prev, [sectionId]: (prev[sectionId] ?? 0) + 1 }));
    const run = (latestSync.current[sectionId] ?? 0) + 1;
    latestSync.current[sectionId] = run;
    // Cleared first, so a repeat of the same failure is announced again.
    setSyncErrors((prev) => ({ ...prev, [sectionId]: undefined }));
    const settle = (error?: SyncError) => {
      if (latestSync.current[sectionId] === run) setSyncErrors((prev) => ({ ...prev, [sectionId]: error }));
    };
    try {
      await libraryApi.getItems(sectionId, forceRefresh);
      settle();
    } catch (err) {
      settle({ message: err instanceof Error ? err.message : 'Unknown error', signIn: isAuthError(err) });
    } finally {
      setSyncCounts((prev) => ({ ...prev, [sectionId]: Math.max((prev[sectionId] ?? 1) - 1, 0) }));
    }
  };

  const handleRefresh = async (e: React.MouseEvent, sectionId: string) => {
    e.stopPropagation();
    await syncLibrary(sectionId, true);
  };

  if (loading) {
    // Same chrome as the loaded card (heading, type toggle, one library row), so the cards
    // below do not jump down when the list arrives.
    return (
      <div className="bg-decidarr-secondary rounded-xl p-4" role="status" aria-label="Loading libraries">
        <h3 className="text-lg font-semibold text-white mb-4">Select Libraries</h3>
        <div className="flex gap-2 mb-4" aria-hidden="true">
          <div className="flex-1 h-10 rounded-lg bg-decidarr-dark animate-pulse" />
          <div className="flex-1 h-10 rounded-lg bg-decidarr-dark animate-pulse" />
        </div>
        <div className="h-[60px] rounded-lg bg-decidarr-dark animate-pulse" aria-hidden="true" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-decidarr-secondary rounded-xl p-4">
        <div className="text-center">
          <div className="text-4xl mb-3">⚠️</div>
          <p className="text-decidarr-error mb-4">{error}</p>
          
          {isAuthErrorState ? (
            <button
              onClick={logout}
              className="px-4 py-2 bg-decidarr-primary text-decidarr-dark font-medium rounded-lg hover:opacity-90 transition-opacity"
            >
              Sign in again
            </button>
          ) : (
            <button
              onClick={loadSections}
              className="px-4 py-2 bg-decidarr-surface text-decidarr-text font-medium rounded-lg border border-decidarr-border hover:border-decidarr-primary transition-colors"
            >
              Retry
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-decidarr-secondary rounded-xl p-4">
      <h3 className="text-lg font-semibold text-white mb-4">Select Libraries</h3>

      {/* Media Type Toggle */}
      <div className="flex gap-2 mb-4">
        <button
          onClick={() => onMediaTypeChange('movie')}
          className={`flex-1 min-h-[44px] py-2 px-4 rounded-lg font-medium transition-colors ${
            mediaType === 'movie'
              ? 'bg-decidarr-primary text-decidarr-dark'
              : 'bg-decidarr-dark text-gray-400 hover:text-white'
          }`}
        >
          Movies
        </button>
        <button
          onClick={() => onMediaTypeChange('show')}
          className={`flex-1 min-h-[44px] py-2 px-4 rounded-lg font-medium transition-colors ${
            mediaType === 'show'
              ? 'bg-decidarr-primary text-decidarr-dark'
              : 'bg-decidarr-dark text-gray-400 hover:text-white'
          }`}
        >
          TV Shows
        </button>
      </div>

      {/* Library List */}
      <div className="space-y-2">
        {filteredSections.length === 0 ? (
          <p className="text-gray-500 text-center py-4">
            No {mediaType === 'movie' ? 'movie' : 'TV show'} libraries found
          </p>
        ) : (
          filteredSections.map((section) => {
            const isSelected = selectedLibraries.includes(section.id);
            const isSyncing = (syncCounts[section.id] ?? 0) > 0;
            const syncError = isSelected ? syncErrors[section.id] : undefined;

            return (
              <div key={section.id}>
                <div
                  role="group"
                  aria-label={section.title}
                  className={`w-full flex items-center justify-between p-3 rounded-lg transition-colors ${
                    isSelected
                      ? 'bg-decidarr-primary/20 border-2 border-decidarr-primary'
                      : 'bg-decidarr-dark border-2 border-transparent hover:border-gray-700'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleToggle(section.id)}
                    className="flex flex-1 items-center gap-3 min-w-0 self-stretch -my-3 -ml-3 py-3 pl-3 min-h-[44px] text-left"
                    aria-pressed={isSelected}
                  >
                    <span className="text-2xl flex-shrink-0">{section.type === 'movie' ? '🎬' : '📺'}</span>
                    <span className="min-w-0 font-medium text-white [overflow-wrap:anywhere]">{section.title}</span>
                  </button>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {isSelected && (
                      <button
                        type="button"
                        onClick={(e) => handleRefresh(e, section.id)}
                        disabled={isSyncing}
                        className="hit-slop p-1.5 rounded-lg text-gray-400 hover:text-decidarr-primary hover:bg-decidarr-dark/50 transition-colors disabled:opacity-50"
                        title="Refresh library"
                        aria-label={`Refresh ${section.title}`}
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                        </svg>
                      </button>
                    )}
                    {isSyncing ? (
                      <LoadingSpinner size="sm" />
                    ) : isSelected ? (
                      <span className="text-decidarr-primary" aria-hidden="true">✓</span>
                    ) : null}
                  </div>
                </div>
                {syncError && (
                  <div role="alert" className="mt-1 px-1 text-sm text-decidarr-error [overflow-wrap:anywhere]">
                    <p>
                      Could not sync {section.title}: {syncError.message}
                    </p>
                    {syncError.signIn && (
                      <button
                        type="button"
                        onClick={logout}
                        className="touch-target mt-1 px-4 bg-decidarr-primary text-decidarr-dark font-medium rounded-lg hover:opacity-90 transition-opacity"
                      >
                        Sign in again
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
