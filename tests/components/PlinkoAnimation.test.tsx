import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useState } from 'react';
import { render, screen, act, fireEvent } from '@testing-library/react';
import SpinAnimationPlayer from '@/components/SpinAnimationPlayer';

vi.mock('framer-motion', async () => {
  const { createElement } = await import('react');
  const plain = (tag: string) =>
    function Plain({ initial, animate, ...props }: Record<string, unknown>) {
      void initial;
      void animate;
      return createElement(tag, props);
    };
  return { motion: { div: plain('div'), p: plain('p'), span: plain('span'), button: plain('button') } };
});

const START = 1000;
// Longer than any Plinko drop at normal speed.
const AFTER_END = START + 60_000;

let frames: Map<number, FrameRequestCallback>;
let nextFrameId: number;

/** Run every queued animation frame with the given timestamp. */
function frame(timestamp: number) {
  const due = [...frames.values()];
  frames.clear();
  act(() => due.forEach((callback) => callback(timestamp)));
}

/** Longer than the pause on the landed board. */
const pause = () => act(() => vi.advanceTimersByTime(1500));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  frames = new Map();
  nextFrameId = 1;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(nextFrameId, callback);
    return nextFrameId++;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.spyOn(performance, 'now').mockReturnValue(START);
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function renderPlinko() {
  const onComplete = vi.fn();
  const { container } = render(
    <SpinAnimationPlayer
      variant="plinko"
      result={{ title: 'Heat' } as never}
      speed="normal"
      onComplete={onComplete}
    />
  );
  const ball = () => {
    const { left, top } = container.querySelector<HTMLElement>(
      '.rounded-full.bg-decidarr-primary'
    )!.style;
    return { x: parseFloat(left), y: parseFloat(top) };
  };
  return { onComplete, ball };
}

function expectOnBoard({ x, y }: { x: number; y: number }) {
  expect(x).toBeGreaterThanOrEqual(0);
  expect(x).toBeLessThanOrEqual(100);
  expect(y).toBeGreaterThanOrEqual(0);
  expect(y).toBeLessThanOrEqual(100);
}

const LANDED = { x: 50, y: 92 };

describe('Plinko drop', () => {
  it('survives a first frame timestamped before the start time', () => {
    const { onComplete, ball } = renderPlinko();

    frame(START - 5);
    expect(ball()).toEqual({ x: 50, y: 4 });
    expect(onComplete).not.toHaveBeenCalled();

    frame(START + 1000);
    expectOnBoard(ball());
    expect(ball().y).toBeGreaterThan(4);

    frame(AFTER_END);
    expect(ball()).toEqual(LANDED);
    pause();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('lands the ball and completes once on frames past the end', () => {
    const { onComplete, ball } = renderPlinko();

    frame(AFTER_END);
    frame(AFTER_END + 16);
    pause();

    expect(ball()).toEqual(LANDED);
    expect(screen.getByText('Heat', { selector: 'p' })).toBeInTheDocument();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Skip', () => fireEvent.click(screen.getByRole('button', { name: /skip/i }))],
    ['Esc', () => fireEvent.keyDown(document, { key: 'Escape' })],
  ])('%s during the drop ends it and completes once', (_name, end) => {
    const { onComplete, ball } = renderPlinko();
    frame(START + 500);
    expect(onComplete).not.toHaveBeenCalled();

    // Assert before any further frame: a late frame would land the ball on its own.
    end();
    expect(ball()).toEqual(LANDED);
    expect(onComplete).not.toHaveBeenCalled();

    end();
    frame(START + 1000);
    expect(ball()).toEqual(LANDED);
    frame(AFTER_END);

    expect(ball()).toEqual(LANDED);
    expect(screen.getByText('Heat', { selector: 'p' })).toBeInTheDocument();
    pause();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});

describe('Plinko board', () => {
  const OTHERS = ['Alien', 'Brazil', 'Casino', 'Dune', 'Eraserhead', 'Fargo'].map((title) => ({ title }));

  function renderBoard({ slot = 3, otherTitles = OTHERS, reducedMotion = false } = {}) {
    vi.stubGlobal('matchMedia', () => ({
      matches: reducedMotion,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const onComplete = vi.fn();
    const { container } = render(
      <SpinAnimationPlayer
        variant="plinko"
        result={{ title: 'Heat' } as never}
        otherTitles={otherTitles}
        // The middle of the range that picks this slot.
        random={() => (slot + 0.5) / 7}
        speed="normal"
        onComplete={onComplete}
      />
    );
    const slots = () => screen.getAllByTestId('plinko-slot').map((el) => el.textContent);
    /** The slot the ball is over: the seven slots share the board's width equally. */
    const ballSlot = () => {
      const { left, top } = screen.getByTestId('plinko-ball').style;
      expect(parseFloat(top)).toBe(92);
      return Math.floor((parseFloat(left) / 100) * 7);
    };
    return { container, onComplete, slots, ballSlot };
  }

  it.each([0, 1, 2, 3, 4, 5, 6])('can draw slot %i: the ball ends there and it shows the pick', (slot) => {
    const { slots, ballSlot } = renderBoard({ slot });

    frame(AFTER_END);

    expect(slots()).toHaveLength(7);
    expect(ballSlot()).toBe(slot);
    expect(slots()[slot]).toBe('Heat');
  });

  it('shows the other titles in the other slots, in order', () => {
    const { slots } = renderBoard({ slot: 2 });
    expect(slots()).toEqual(['Alien', 'Brazil', 'Heat', 'Casino', 'Dune', 'Eraserhead', 'Fargo']);
  });

  it.each([
    ['a small pool', OTHERS.slice(0, 2), ['Alien', 'Brazil', '', 'Heat', '', '', '']],
    ['a pool of one', [], ['', '', '', 'Heat', '', '', '']],
  ])('leaves the extra slots empty for %s, with no placeholder labels', (_name, otherTitles, expected) => {
    const { container, slots } = renderBoard({ otherTitles });
    expect(slots()).toEqual(expected);
    frame(AFTER_END);
    expect(container.textContent).not.toMatch(/Slot \d/);
  });

  it.each([
    ['Skip', false, () => fireEvent.click(screen.getByRole('button', { name: /skip/i }))],
    ['Esc', false, () => fireEvent.keyDown(document, { key: 'Escape' })],
    ['Reduced motion', true, () => {}],
  ])('%s puts the ball in the drawn slot at once', (_name, reducedMotion, end) => {
    const { onComplete, ballSlot } = renderBoard({ slot: 6, reducedMotion });

    end();

    expect(ballSlot()).toBe(6);
    pause();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});

describe('Plinko pause on the landed board', () => {
  const RESULT = 'Your fate has been decided!';

  /** Swaps the board for the result screen on completion, as the dashboard does. */
  function Screen({ onComplete }: { onComplete: () => void }) {
    const [done, setDone] = useState(false);
    if (done) return <h2>{RESULT}</h2>;
    return (
      <SpinAnimationPlayer
        variant="plinko"
        result={{ title: 'Heat' } as never}
        random={() => 5.5 / 7}
        speed="normal"
        onComplete={() => {
          onComplete();
          setDone(true);
        }}
      />
    );
  }

  const skip = () => fireEvent.click(screen.getByRole('button', { name: /skip/i }));
  const esc = () => fireEvent.keyDown(document, { key: 'Escape' });
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

  function expectLandedBoard() {
    const slot = screen.getAllByTestId('plinko-slot')[5];
    expect(slot).toHaveTextContent('Heat');
    expect(slot).toHaveClass('ring-2');
    expect(screen.getByText('Heat', { selector: 'p' })).toBeInTheDocument();
    const { left, top } = screen.getByTestId('plinko-ball').style;
    expect(parseFloat(top)).toBe(92);
    expect(Math.floor((parseFloat(left) / 100) * 7)).toBe(5);
    expect(screen.queryByText(RESULT)).not.toBeInTheDocument();
  }

  it.each([
    ['the drop ending', false, () => frame(AFTER_END)],
    ['Skip', false, skip],
    ['Esc', false, esc],
    ['reduced motion, with no drop', true, () => {}],
  ])('holds the landed board after %s, then shows the result once', (_name, reducedMotion, land) => {
    vi.stubGlobal('matchMedia', () => ({
      matches: reducedMotion,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const onComplete = vi.fn();
    render(<Screen onComplete={onComplete} />);

    land();
    expectLandedBoard();
    wait(500);
    // A second Skip or Esc during the pause neither cuts it short nor restarts it.
    skip();
    esc();
    wait(499);
    expectLandedBoard();
    expect(onComplete).not.toHaveBeenCalled();

    wait(501);
    expect(screen.getByText(RESULT)).toBeInTheDocument();
    esc();
    frame(AFTER_END);
    wait(60_000);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});

describe('the other animations do not pause', () => {
  function renderStyle(variant: 'slots' | 'roulette' | 'wheel') {
    const onComplete = vi.fn();
    render(
      <SpinAnimationPlayer variant={variant} result={{ title: 'Heat' } as never} speed="normal" onComplete={onComplete} />
    );
    return onComplete;
  }

  it.each(['slots', 'roulette', 'wheel'] as const)('%s completes on Skip at once', (variant) => {
    const onComplete = renderStyle(variant);
    fireEvent.click(screen.getByRole('button', { name: /skip/i }));
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it.each(['roulette', 'wheel'] as const)('%s completes on the frame that ends it', (variant) => {
    const onComplete = renderStyle(variant);
    frame(AFTER_END);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('slots completes as the last reel stops, 2200 ms in', () => {
    const onComplete = renderStyle('slots');
    act(() => vi.advanceTimersByTime(2199));
    expect(onComplete).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});
