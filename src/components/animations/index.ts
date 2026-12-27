export type {
  AnimationSpeed,
  AnimationStyle,
  ResolvedAnimationStyle,
  PlexItem,
} from './types';

export {
  ANIMATION_STYLE_LABELS,
  ANIMATION_SPEED_LABELS,
} from './types';

export {
  getAnimationDurationMs,
  resolveAnimationStyle,
  pickRandomAnimation,
  getPosterUrl,
  prefersReducedMotion,
} from './utils';

export { usePrefersReducedMotion } from './usePrefersReducedMotion';
export { useSpinLifecycle } from './useSpinLifecycle';

export { SlotsAnimation, getSlotsRunMs } from './slots';
export { RouletteAnimation } from './roulette';
export { WheelOfFortuneAnimation } from './wheel';
export { PlinkoAnimation } from './plinko';
export { plinkoDropMs } from './plinko-physics';
