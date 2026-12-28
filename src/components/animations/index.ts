export type {
  AnimationStyle,
  ResolvedAnimationStyle,
  PlexItem,
} from './types';

export { ANIMATION_STYLE_LABELS } from './types';

export {
  resolveAnimationStyle,
  pickRandomAnimation,
  getPosterUrl,
  prefersReducedMotion,
} from './utils';

export { usePrefersReducedMotion } from './usePrefersReducedMotion';
export { useSpinLifecycle } from './useSpinLifecycle';

export { SlotsAnimation, SLOTS_RUN_MS } from './slots';
export { RouletteAnimation, ROULETTE_RUN_MS } from './roulette';
export { WheelOfFortuneAnimation, WHEEL_RUN_MS } from './wheel';
export { PlinkoAnimation } from './plinko';
export { PLINKO_DROP_MS } from './plinko-physics';
