'use client';

import type { ResolvedAnimationStyle } from '@/components/animations';
import {
  PlinkoAnimation,
  RouletteAnimation,
  SlotsAnimation,
  WheelOfFortuneAnimation,
  type PlexItem,
} from '@/components/animations';
import FitToWidth from '@/components/FitToWidth';

/** Nothing is drawn yet, so no machine can give the pick away. */
const NO_PICK: PlexItem = { plexId: '', title: '', type: 'movie' };

interface IdleMachineProps {
  variant: ResolvedAnimationStyle;
}

/** The machine a spin would run, standing still. */
export default function IdleMachine({ variant }: IdleMachineProps) {
  return (
    <div className="idle-machine pointer-events-none flex w-full justify-center" aria-hidden="true" data-testid="idle-machine">
      {variant === 'plinko' ? (
        <PlinkoAnimation result={NO_PICK} progress={0} />
      ) : (
        <FitToWidth>
          {variant === 'slots' && <SlotsAnimation progress={0} />}
          {variant === 'roulette' && <RouletteAnimation result={NO_PICK} progress={0} />}
          {variant === 'wheel' && <WheelOfFortuneAnimation result={NO_PICK} progress={0} />}
        </FitToWidth>
      )}
    </div>
  );
}
