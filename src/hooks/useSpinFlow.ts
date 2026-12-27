'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import { selectionApi, AnimationStyle, isAuthError } from '@/lib/api';
import { resolveAnimationStyle, ResolvedAnimationStyle } from '@/components/animations';
import {
  Filters,
  type SelectionResultResponse,
  type MediaType,
  type TvSelectionMode,
} from '@decidarr/api-contracts';

export type SpinPhase = 'idle' | 'loading' | 'animating' | 'result';

export interface UseSpinFlowOptions {
  selectedLibraries: string[];
  mediaType: MediaType;
  filters: Filters;
  tvSelectionMode: TvSelectionMode;
  animationStyle: AnimationStyle;
  /** The machine to run, when the screen has already shown one (Random picks it before the spin). */
  variant?: ResolvedAnimationStyle;
  /** The spin is in the user's history. Told once the machine is done, so the list cannot give away the pick. */
  onHistoryRecorded?: () => void;
}

export function useSpinFlow({
  selectedLibraries,
  mediaType,
  filters,
  tvSelectionMode,
  animationStyle,
  variant: chosenVariant,
  onHistoryRecorded,
}: UseSpinFlowOptions) {
  const [phase, setPhase] = useState<SpinPhase>('idle');
  const [pendingResult, setPendingResult] = useState<SelectionResultResponse | null>(null);
  const [activeVariant, setActiveVariant] = useState<ResolvedAnimationStyle>('slots');
  const [result, setResult] = useState<SelectionResultResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The error is a refused session or Plex token: only signing in again helps. */
  const [signInRequired, setSignInRequired] = useState(false);
  const [stats, setStats] = useState<{ totalMatches: number } | null>(null);

  // One selection request at a time: a repeated click or a held Enter key on a button that is
  // still leaving the page must not start a second spin (and a second history entry).
  const requestInFlightRef = useRef(false);

  /** Counts answered spins, so each one gets its own machine. */
  const [spinId, setSpinId] = useState(0);
  const historyUntoldRef = useRef(false);
  // On the phase, not on landing: the machine can also be left early, by viewing an old spin or
  // switching between movies and shows.
  useEffect(() => {
    if (phase === 'animating' || !historyUntoldRef.current) return;
    historyUntoldRef.current = false;
    onHistoryRecorded?.();
  }, [phase, onHistoryRecorded]);

  const handleSpin = useCallback(async () => {
    if (selectedLibraries.length === 0 || requestInFlightRef.current) return;
    requestInFlightRef.current = true;

    setPhase('loading');
    setError(null);
    setSignInRequired(false);
    setResult(null);
    setPendingResult(null);

    const variant = chosenVariant ?? resolveAnimationStyle(animationStyle);
    setActiveVariant(variant);

    try {
      const data = await selectionApi.getRandom({
        libraryIds: selectedLibraries,
        mediaType,
        filters,
        tvSelectionMode: mediaType === 'show' ? tvSelectionMode : undefined,
      });

      setPendingResult(data);
      setStats(data.stats);
      // The server recorded this spin in the user's history before answering.
      historyUntoldRef.current = true;
      setSpinId((id) => id + 1);
      setPhase('animating');
    } catch (err) {
      if (isAuthError(err)) {
        setSignInRequired(true);
        setError(err.message);
      } else if (err instanceof Error && 'code' in err) {
        const apiError = err as { code?: string; message: string };
        if (apiError.code === 'NO_ITEMS_IN_LIBRARIES' || apiError.code === 'NO_ITEMS_MATCH_FILTERS') {
          setError('No items found matching your criteria');
        } else if (apiError.code === 'NO_LIBRARIES') {
          setError('At least one library must be selected');
        } else if (apiError.code === 'NO_ACCESSIBLE_LIBRARIES') {
          setError('No accessible libraries selected');
        } else if (apiError.code === 'MACHINE_ID_MISSING') {
          setError('Plex machine ID not configured');
        } else {
          setError(apiError.message || 'Something went wrong. Please try again.');
        }
      } else {
        setError('Something went wrong. Please try again.');
      }
      setPhase('idle');
    } finally {
      requestInFlightRef.current = false;
    }
  }, [selectedLibraries, mediaType, filters, tvSelectionMode, animationStyle, chosenVariant]);

  const handleAnimationComplete = useCallback(() => {
    if (pendingResult) {
      setResult(pendingResult);
      setPendingResult(null);
    }
    setPhase('result');
  }, [pendingResult]);

  const handleSpinAgain = useCallback(() => {
    if (requestInFlightRef.current) return;
    setResult(null);
    setPhase('idle');
    void handleSpin();
  }, [handleSpin]);

  const resetResult = useCallback(() => {
    setResult(null);
    setPhase('idle');
  }, []);

  const showHistoryResult = useCallback((historyResult: SelectionResultResponse) => {
    setResult(historyResult);
    setPhase('result');
  }, []);

  return {
    phase,
    spinId,
    pendingResult,
    activeVariant,
    result,
    error,
    signInRequired,
    stats,
    setError,
    setResult,
    setPhase,
    handleSpin,
    handleAnimationComplete,
    handleSpinAgain,
    resetResult,
    showHistoryResult,
  };
}
