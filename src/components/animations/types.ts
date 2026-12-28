import type { AnimationStyle } from '@decidarr/api-contracts';

// Re-export types for local use
export type { AnimationStyle };

export type ResolvedAnimationStyle = Exclude<AnimationStyle, 'random'>;

export interface PlexItem {
  plexId: string;
  title: string;
  type: string;
  year?: number;
  posterUrl?: string;
  art?: string;
  [key: string]: unknown;
}

export const ANIMATION_STYLE_LABELS: Record<AnimationStyle, string> = {
  slots: 'Slots',
  roulette: 'Roulette Wheel',
  wheel: 'Wheel of Fortune',
  plinko: 'Plinko',
  random: 'Random',
};
