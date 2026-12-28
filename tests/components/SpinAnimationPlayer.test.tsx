import { vi, describe, it, expect, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import SpinAnimationPlayer, { LANDING_HOLD_MS } from '@/components/SpinAnimationPlayer';
import { RouletteAnimation } from '@/components/animations/roulette';
import { WheelOfFortuneAnimation } from '@/components/animations/wheel';
import { SlotsAnimation } from '@/components/animations/slots';

vi.mock('framer-motion', () => ({
  motion: {
    div: ({ children, title }: React.PropsWithChildren<{ title?: string }>) => <div title={title}>{children}</div>,
    span: ({ children }: React.PropsWithChildren) => <span>{children}</span>,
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

const result = { plexId: '1', title: 'Inception', type: 'movie' };

// What each style shows once landed; the wheel and Plinko have their own tests.
describe('landed frames', () => {
  it('roulette names the pick only once landed', () => {
    const { rerender } = render(<RouletteAnimation result={result} progress={0.9} />);
    expect(screen.queryByTitle('Inception')).not.toBeInTheDocument();
    rerender(<RouletteAnimation result={result} progress={1} />);
    expect(screen.getByTitle('Inception')).toHaveTextContent('Inception');
  });

  it('wheel names the pick only once landed', () => {
    const { container, rerender } = render(<WheelOfFortuneAnimation result={result} progress={0.9} />);
    expect(container.innerHTML).not.toContain('Inception');
    expect(screen.getAllByText('Lady Luck').length).toBeGreaterThan(0);
    rerender(<WheelOfFortuneAnimation result={result} progress={1} />);
    expect(container).toHaveTextContent('Inception');
    expect(screen.queryByText('Lady Luck')).not.toBeInTheDocument();
  });

  it('roulette shows the poster only once landed', () => {
    const withPoster = { ...result, posterUrl: 'https://image.test/inception.jpg' };
    const { container, rerender } = render(<RouletteAnimation result={withPoster} progress={0.9} />);
    expect(container.querySelector('image')).toHaveAttribute('opacity', '0');
    rerender(<RouletteAnimation result={withPoster} progress={1} />);
    expect(container.querySelector('image')).toHaveAttribute('opacity', '1');
  });

  it('slots stops its reels once landed', () => {
    const { container, rerender } = render(<SlotsAnimation progress={0.5} />);
    expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);
    rerender(<SlotsAnimation progress={1} />);
    expect(container.querySelectorAll('.animate-pulse')).toHaveLength(0);
  });
});

describe('SpinAnimationPlayer', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each([
    ['slots', 4000],
    ['roulette', 5600],
    ['wheel', 5600],
  ] as const)('%s runs for %i ms, then holds the landed frame', (variant, runMs) => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
    const onComplete = vi.fn();
    render(<SpinAnimationPlayer variant={variant} result={result} onComplete={onComplete} />);

    // Had it landed already, the hold would run out in the second step.
    act(() => vi.advanceTimersByTime(runMs - 100));
    act(() => vi.advanceTimersByTime(LANDING_HOLD_MS));
    expect(onComplete).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(LANDING_HOLD_MS));
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it.each(['slots', 'roulette', 'wheel', 'plinko'] as const)('%s completes on Skip at once', (variant) => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
    const onComplete = vi.fn();
    render(<SpinAnimationPlayer variant={variant} result={result} onComplete={onComplete} />);

    fireEvent.click(screen.getByRole('button', { name: /skip/i }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});
