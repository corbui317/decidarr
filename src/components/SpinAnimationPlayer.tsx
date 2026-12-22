'use client';

import { useRef, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import type { OtherTitle } from '@decidarr/api-contracts';
import {
  AnimationSpeed,
  PlexItem,
  ResolvedAnimationStyle,
  SlotsAnimation,
  RouletteAnimation,
  WheelOfFortuneAnimation,
  PlinkoAnimation,
  usePrefersReducedMotion,
} from '@/components/animations';
import type { SpinAnimationHandle } from '@/components/animations/SpinAnimationHandle';

/** How long the landed frame (winner ring, title) stays on screen before the result card. */
export const LANDING_HOLD_MS = 700;

interface SpinAnimationPlayerProps {
  variant: ResolvedAnimationStyle;
  result: PlexItem;
  speed: AnimationSpeed;
  /** Shown by Plinko in the slots the pick does not take. */
  otherTitles?: OtherTitle[];
  random?: () => number;
  onComplete: () => void;
  onSkipReady?: (skip: () => void) => void;
}

export default function SpinAnimationPlayer({
  variant,
  result,
  speed,
  otherTitles,
  random,
  onComplete,
  onSkipReady,
}: SpinAnimationPlayerProps) {
  const animRef = useRef<SpinAnimationHandle>(null);
  const reducedMotion = usePrefersReducedMotion();

  const onCompleteRef = useRef(onComplete);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skippedRef = useRef(false);
  const completedRef = useRef(false);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  const completeNow = useCallback(() => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (completedRef.current) return;
    completedRef.current = true;
    onCompleteRef.current();
  }, []);

  // Variants call this the moment they show their landed frame.
  const handleLanded = useCallback(() => {
    if (completedRef.current) return;
    if (skippedRef.current) {
      completeNow();
      return;
    }
    if (holdTimerRef.current) return;
    holdTimerRef.current = setTimeout(completeNow, LANDING_HOLD_MS);
  }, [completeNow]);

  useEffect(
    () => () => {
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    },
    []
  );

  const handleSkip = useCallback(() => {
    skippedRef.current = true;
    // Lands the variant synchronously; it calls handleLanded, which completes at once.
    animRef.current?.skip();
    // The variant may already have landed and be holding: end the hold now.
    completeNow();
  }, [completeNow]);

  useEffect(() => {
    onSkipReady?.(handleSkip);
  }, [onSkipReady, handleSkip]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleSkip();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [handleSkip]);

  const common = {
    ref: animRef,
    result,
    speed,
    reducedMotion,
    onComplete: handleLanded,
  };

  return (
    <div className="flex flex-col items-center w-full">
      {variant === 'slots' && <SlotsAnimation {...common} />}
      {variant === 'roulette' && <RouletteAnimation {...common} />}
      {variant === 'wheel' && <WheelOfFortuneAnimation {...common} />}
      {variant === 'plinko' && <PlinkoAnimation {...common} otherTitles={otherTitles} random={random} />}

      <motion.button
        type="button"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        onClick={handleSkip}
        className="mt-8 px-6 py-2 rounded-lg border border-gray-600 text-gray-300
                   hover:border-decidarr-primary hover:text-white transition-colors text-sm"
      >
        Skip (Esc)
      </motion.button>
    </div>
  );
}
