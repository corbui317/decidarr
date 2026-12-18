import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import SpinAnimationPlayer, { LANDING_HOLD_MS } from '@/components/SpinAnimationPlayer';
import type { SpinAnimationHandle } from '@/components/animations/SpinAnimationHandle';

vi.mock('framer-motion', () => ({
  motion: {
    p: ({ children, className }: React.PropsWithChildren<{ className?: string }>) => (
      <p className={className}>{children}</p>
    ),
    button: ({ children, onClick }: React.PropsWithChildren<{ onClick?: () => void }>) => (
      <button type="button" onClick={onClick}>
        {children}
      </button>
    ),
  },
}));

vi.mock('@/components/animations', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/animations')>();
  const { forwardRef, useImperativeHandle } = await import('react');
  const SlotsAnimation = forwardRef<SpinAnimationHandle, { onComplete: () => void }>(
    function StubVariant({ onComplete }, ref) {
      useImperativeHandle(ref, () => ({ skip: onComplete, duration: 'normal' as const }), [onComplete]);
      return (
        <button type="button" onClick={onComplete}>
          land
        </button>
      );
    }
  );
  return { ...actual, SlotsAnimation };
});

const result = { plexId: '1', title: 'Inception', type: 'movie' };

describe('SpinAnimationPlayer landing hold', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('keeps the landed frame on screen before completing', () => {
    const onComplete = vi.fn();
    render(<SpinAnimationPlayer variant="slots" result={result} speed="normal" onComplete={onComplete} />);

    fireEvent.click(screen.getByText('land'));
    act(() => vi.advanceTimersByTime(LANDING_HOLD_MS - 1));
    expect(onComplete).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(1));
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('Escape during the hold completes at once, and only once', () => {
    const onComplete = vi.fn();
    render(<SpinAnimationPlayer variant="slots" result={result} speed="normal" onComplete={onComplete} />);

    fireEvent.click(screen.getByText('land'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onComplete).toHaveBeenCalledTimes(1);

    act(() => vi.advanceTimersByTime(LANDING_HOLD_MS * 2));
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('Skip before landing completes at once with no hold', () => {
    const onComplete = vi.fn();
    render(<SpinAnimationPlayer variant="slots" result={result} speed="normal" onComplete={onComplete} />);

    fireEvent.click(screen.getByText('Skip (Esc)'));
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('with reduced motion, shows the landed wheel at once and still holds it', () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn((query: string) => ({
      matches: true,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;
    try {
      const onComplete = vi.fn();
      const { container } = render(
        <SpinAnimationPlayer variant="wheel" result={result} speed="normal" onComplete={onComplete} />
      );
      const strip = container.querySelector<HTMLElement>('[style*="translateY"]');
      expect(strip?.style.transform).toBe('translateY(-76px)');
      expect(onComplete).not.toHaveBeenCalled();

      act(() => vi.advanceTimersByTime(LANDING_HOLD_MS));
      expect(onComplete).toHaveBeenCalledTimes(1);
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it('never completes after unmount', () => {
    const onComplete = vi.fn();
    const { unmount } = render(
      <SpinAnimationPlayer variant="slots" result={result} speed="normal" onComplete={onComplete} />
    );

    fireEvent.click(screen.getByText('land'));
    unmount();
    act(() => vi.advanceTimersByTime(LANDING_HOLD_MS * 2));
    expect(onComplete).not.toHaveBeenCalled();
  });
});
