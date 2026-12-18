import { vi, describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { WheelOfFortuneAnimation } from '@/components/animations/wheel';

vi.mock('framer-motion', () => ({
  motion: {
    p: ({ children, className }: React.PropsWithChildren<{ className?: string }>) => (
      <p className={className}>{children}</p>
    ),
  },
}));

const result = { plexId: '1', title: 'Inception', type: 'movie' };

describe('WheelOfFortuneAnimation', () => {
  it('rests with the winning segment centered under the pointer', () => {
    const onComplete = vi.fn();
    const { container } = render(
      <WheelOfFortuneAnimation result={result} speed="normal" reducedMotion onComplete={onComplete} />
    );

    const strip = container.querySelector<HTMLElement>('[style*="translateY"]');
    // Winner is segment 3 (56px each): its center is 3 * 56 + 28 = 196px down the strip.
    // The pointer is at the center of the 240px window, so the strip must rest at 120 - 196 = -76px.
    expect(strip?.style.transform).toBe('translateY(-76px)');
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('renders enough copies to cover the window for the whole spin', () => {
    const { container } = render(
      <WheelOfFortuneAnimation result={result} speed="normal" reducedMotion onComplete={vi.fn()} />
    );
    const strip = container.querySelector<HTMLElement>('[style*="translateY"]');
    // 5 copies x 8 segments: 2240px, more than the 1792px travel + 240px window + 76px rest offset.
    expect(strip?.children).toHaveLength(40);
  });
});
