import type { AnimationStyle, ResolvedAnimationStyle } from './types';

const RESOLVED_STYLES: ResolvedAnimationStyle[] = ['slots', 'roulette', 'wheel', 'plinko'];

export function resolveAnimationStyle(setting: AnimationStyle): ResolvedAnimationStyle {
  if (setting === 'random') {
    return pickRandomAnimation();
  }
  return setting;
}

export function pickRandomAnimation(): ResolvedAnimationStyle {
  return RESOLVED_STYLES[Math.floor(Math.random() * RESOLVED_STYLES.length)];
}

import { plexImageUrl } from '@/lib/plex-image';

export function getPosterUrl(item: {
  posterUrl?: string;
  art?: string;
  thumbPath?: string;
  artPath?: string;
}): string | null {
  return (
    plexImageUrl(item.thumbPath) ||
    plexImageUrl(item.artPath) ||
    item.posterUrl ||
    item.art ||
    null
  );
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
