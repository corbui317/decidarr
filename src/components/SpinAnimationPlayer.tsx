'use client';

import { useEffect } from 'react';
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
  getAnimationDurationMs,
  getSlotsRunMs,
  usePrefersReducedMotion,
  useSpinLifecycle,
} from '@/components/animations';

export { LANDING_HOLD_MS } from '@/components/animations/useSpinLifecycle';

interface SpinAnimationPlayerProps {
  variant: ResolvedAnimationStyle;
  result: PlexItem;
  speed: AnimationSpeed;
  /** Shown by Plinko in the slots the pick does not take. */
  otherTitles?: OtherTitle[];
  random?: () => number;
  onComplete: () => void;
}

export default function SpinAnimationPlayer({
  variant,
  result,
  speed,
  otherTitles,
  random,
  onComplete,
}: SpinAnimationPlayerProps) {
  const reducedMotion = usePrefersReducedMotion();
  const durationMs = variant === 'slots' ? getSlotsRunMs(speed) : getAnimationDurationMs(variant, speed);
  const { progress, skip } = useSpinLifecycle({ durationMs, reducedMotion, onComplete });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        skip();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [skip]);

  return (
    <div className="flex flex-col items-center w-full">
      {variant === 'slots' && <SlotsAnimation speed={speed} progress={progress} />}
      {variant === 'roulette' && <RouletteAnimation result={result} progress={progress} />}
      {variant === 'wheel' && <WheelOfFortuneAnimation result={result} progress={progress} />}
      {variant === 'plinko' && (
        <PlinkoAnimation result={result} progress={progress} otherTitles={otherTitles} random={random} />
      )}

      <motion.button
        type="button"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        onClick={skip}
        className="mt-8 px-6 py-2 rounded-lg border border-gray-600 text-gray-300
                   hover:border-decidarr-primary hover:text-white transition-colors text-sm"
      >
        Skip (Esc)
      </motion.button>
    </div>
  );
}
