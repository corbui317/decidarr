'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { libraryApi, isAuthError } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { Check, Film, RefreshCw, TriangleAlert, Tv } from 'lucide-react';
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

  // A remembered library can be gone from Plex by now: it is dropped rather than left selected.
  useEffect(() => {
    if (loading || error) return;
    const gone = selectedLibraries.filter((id) => !sections.some((section) => section.id === id));
    if (gone.length > 0) onSelect(selectedLibraries.filter((id) => !gone.includes(id)));
  }, [loading, error, sections, selectedLibraries, onSelect]);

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
      <div className="card" role="status" aria-label="Loading libraries">
        <h3 className="font-semibold mb-3">Select Libraries</h3>
        <div className="h-[52px] mb-3 rounded-[10px] bg-decidarr-well animate-pulse" aria-hidden="true" />
        <div className="h-[50px] rounded-[10px] bg-decidarr-well animate-pulse" aria-hidden="true" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="card">
        <div className="text-center">
          <TriangleAlert className="mx-auto mb-3 h-8 w-8 text-decidarr-error" aria-hidden="true" />
          <p className="text-decidarr-error mb-4">{error}</p>
          
          {isAuthErrorState ? (
            <button
              onClick={logout}
              className="btn btn-primary"
            >
              Sign in again
            </button>
          ) : (
            <button
              onClick={loadSections}
              className="btn btn-secondary"
            >
              Retry
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="card">
      <h3 className="font-semibold mb-3">Select Libraries</h3>

      {/* Media Type Toggle */}
      <div className="segments mb-3">
        <button
          onClick={() => onMediaTypeChange('movie')}
          aria-pressed={mediaType === 'movie'}
        >
          Movies
        </button>
        <button
          onClick={() => onMediaTypeChange('show')}
          aria-pressed={mediaType === 'show'}
        >
          TV Shows
        </button>
      </div>

      {/* Library List */}
      <div className="space-y-2">
        {filteredSections.length === 0 ? (
          <p className="text-decidarr-text-muted text-center py-4">
            No {mediaType === 'movie' ? 'movie' : 'TV show'} libraries found
          </p>
        ) : (
          filteredSections.map((section) => {
            const isSelected = selectedLibraries.includes(section.id);
            const TypeIcon = section.type === 'movie' ? Film : Tv;
            const isSyncing = (syncCounts[section.id] ?? 0) > 0;
            const syncError = isSelected ? syncErrors[section.id] : undefined;

            return (
              <div key={section.id}>
                <div
                  role="group"
                  aria-label={section.title}
                  className={`w-full flex items-center justify-between p-3 rounded-[10px] border transition-colors ${
                    isSelected
                      ? 'bg-decidarr-primary/15 border-decidarr-primary'
                      : 'bg-decidarr-well border-transparent hover:border-decidarr-border'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleToggle(section.id)}
                    className="flex flex-1 items-center gap-3 min-w-0 self-stretch -my-3 -ml-3 py-3 pl-3 min-h-[44px] text-left"
                    aria-pressed={isSelected}
                  >
                    <TypeIcon className={`h-5 w-5 flex-shrink-0 ${isSelected ? 'text-decidarr-primary' : 'text-decidarr-text-muted'}`} aria-hidden="true" />
                    <span className="min-w-0 font-medium text-decidarr-text [overflow-wrap:anywhere]">{section.title}</span>
                  </button>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {isSelected && (
                      <button
                        type="button"
                        onClick={(e) => handleRefresh(e, section.id)}
                        disabled={isSyncing}
                        className="hit-slop p-1.5 rounded-lg text-decidarr-text-muted hover:text-decidarr-primary hover:bg-decidarr-dark/50 transition-colors disabled:opacity-50"
                        title="Refresh library"
                        aria-label={`Refresh ${section.title}`}
                      >
                        <RefreshCw className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                    {isSyncing ? (
                      <LoadingSpinner size="sm" />
                    ) : isSelected ? (
                      <Check className="h-5 w-5 text-decidarr-primary" aria-hidden="true" />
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
                        className="btn btn-primary mt-1"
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
