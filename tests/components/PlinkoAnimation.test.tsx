import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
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
  return { motion: { div: plain('div'), p: plain('p'), button: plain('button') } };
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

beforeEach(() => {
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
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('lands the ball and completes once on frames past the end', () => {
    const { onComplete, ball } = renderPlinko();

    frame(AFTER_END);
    frame(AFTER_END + 16);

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
    expect(onComplete).toHaveBeenCalledTimes(1);

    end();
    frame(START + 1000);
    expect(ball()).toEqual(LANDED);
    frame(AFTER_END);

    expect(ball()).toEqual(LANDED);
    expect(screen.getByText('Heat', { selector: 'p' })).toBeInTheDocument();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});
