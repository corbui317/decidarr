import { vi, describe, it, expect, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import SpinAnimationPlayer from '@/components/SpinAnimationPlayer';
import { RouletteAnimation } from '@/components/animations/roulette';
import { WheelOfFortuneAnimation } from '@/components/animations/wheel';
import { getSlotsRunMs, SlotsAnimation } from '@/components/animations/slots';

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

  it('slots keeps its run lengths: the last reel stops 400 ms after the first', () => {
    expect((['fast', 'normal', 'dramatic'] as const).map(getSlotsRunMs)).toEqual([1120, 2200, 4000]);
  });

  it('slots stops its reels once landed', () => {
    const { container, rerender } = render(<SlotsAnimation speed="normal" progress={0.5} />);
    expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);
    rerender(<SlotsAnimation speed="normal" progress={1} />);
    expect(container.querySelectorAll('.animate-pulse')).toHaveLength(0);
  });
});

describe('SpinAnimationPlayer', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(['slots', 'roulette', 'wheel', 'plinko'] as const)('%s completes on Skip at once', (variant) => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
    const onComplete = vi.fn();
    render(<SpinAnimationPlayer variant={variant} result={result} speed="normal" onComplete={onComplete} />);

    fireEvent.click(screen.getByRole('button', { name: /skip/i }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});
