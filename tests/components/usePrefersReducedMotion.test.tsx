import { vi, describe, it, expect, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { usePrefersReducedMotion } from '@/components/animations/usePrefersReducedMotion';

const originalMatchMedia = window.matchMedia;

function mockReducedMotion(matches: boolean) {
  window.matchMedia = vi.fn((query: string) => ({
    matches,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

describe('usePrefersReducedMotion', () => {
  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it('reports the preference on the very first render', () => {
    mockReducedMotion(true);
    const seen: boolean[] = [];
    renderHook(() => {
      const value = usePrefersReducedMotion();
      seen.push(value);
      return value;
    });
    expect(seen[0]).toBe(true);
  });

  it('is false when the user has not asked for reduced motion', () => {
    mockReducedMotion(false);
    const { result } = renderHook(() => usePrefersReducedMotion());
    expect(result.current).toBe(false);
  });
});
