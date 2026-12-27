'use client';

import { useEffect } from 'react';
import { motion } from 'framer-motion';
import FitToWidth from '@/components/FitToWidth';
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
  plinkoDropMs,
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
  const durationMs =
    variant === 'slots'
      ? getSlotsRunMs(speed)
      : variant === 'plinko'
        ? plinkoDropMs(speed)
        : getAnimationDurationMs(variant, speed);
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
      {/* A phone shows the machine nearly as wide as the screen; Plinko's board sizes itself. */}
      {variant === 'slots' && (
        <FitToWidth>
          <SlotsAnimation speed={speed} progress={progress} />
        </FitToWidth>
      )}
      {variant === 'roulette' && (
        <FitToWidth>
          <RouletteAnimation result={result} progress={progress} />
        </FitToWidth>
      )}
      {variant === 'wheel' && (
        <FitToWidth>
          <WheelOfFortuneAnimation result={result} progress={progress} />
        </FitToWidth>
      )}
      {variant === 'plinko' && (
        <PlinkoAnimation result={result} progress={progress} otherTitles={otherTitles} random={random} speed={speed} />
      )}

      <motion.button
        type="button"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        onClick={skip}
        className="btn btn-secondary mt-8 text-sm max-lg:fixed max-lg:bottom-[max(1.5rem,env(safe-area-inset-bottom,0px))] max-lg:mt-0 max-lg:border-transparent max-lg:bg-transparent max-lg:text-decidarr-text-muted"
      >
        Skip<span className="max-lg:hidden"> (Esc)</span>
      </motion.button>
    </div>
  );
}
