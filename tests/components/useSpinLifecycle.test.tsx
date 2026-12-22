import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { LANDING_HOLD_MS, useSpinLifecycle } from '@/components/animations/useSpinLifecycle';

/** The lifecycle every Spin animation runs on, with a controlled clock. */

const START = 1000;

let frames: Map<number, FrameRequestCallback>;
let nextFrameId: number;

function frame(timestamp: number) {
  const due = [...frames.values()];
  frames.clear();
  act(() => due.forEach((callback) => callback(timestamp)));
}

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  frames = new Map();
  nextFrameId = 1;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(nextFrameId, callback);
    return nextFrameId++;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.spyOn(performance, 'now').mockReturnValue(START);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function start(reducedMotion = false) {
  const onComplete = vi.fn();
  const hook = renderHook(() => useSpinLifecycle({ durationMs: 1000, reducedMotion, onComplete }));
  const progress = () => hook.result.current.progress;
  const skip = () => act(() => hook.result.current.skip());
  return { ...hook, onComplete, progress, skip };
}

describe('useSpinLifecycle', () => {
  it('never goes below 0 on a first frame timestamped before the start', () => {
    const { progress } = start();
    frame(START - 5);
    expect(progress()).toBe(0);
    frame(START + 500);
    expect(progress()).toBe(0.5);
  });

  it('stops at 1, holds the landed frame, then reports once', () => {
    const { progress, onComplete } = start();
    frame(START + 5000);
    expect(progress()).toBe(1);
    expect(frames.size).toBe(0);

    wait(LANDING_HOLD_MS - 1);
    expect(onComplete).not.toHaveBeenCalled();
    wait(1);
    expect(onComplete).toHaveBeenCalledTimes(1);
    wait(LANDING_HOLD_MS * 2);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('lands and reports at once on a skip before landing', () => {
    const { progress, skip, onComplete } = start();
    frame(START + 100);
    skip();
    expect(progress()).toBe(1);
    expect(frames.size).toBe(0);
    expect(onComplete).toHaveBeenCalledTimes(1);
    skip();
    wait(LANDING_HOLD_MS);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('ends the hold on a skip after landing', () => {
    const { skip, onComplete } = start();
    frame(START + 5000);
    skip();
    expect(onComplete).toHaveBeenCalledTimes(1);
    wait(LANDING_HOLD_MS);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('with reduced motion starts landed, and still holds', () => {
    const { progress, onComplete } = start(true);
    expect(progress()).toBe(1);
    expect(frames.size).toBe(0);
    expect(onComplete).not.toHaveBeenCalled();
    wait(LANDING_HOLD_MS);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['mid-animation', START + 100],
    ['during the hold', START + 5000],
  ])('never reports after being left %s', (_name, at) => {
    const { unmount, onComplete } = start();
    frame(at);
    unmount();
    expect(frames.size).toBe(0);
    wait(LANDING_HOLD_MS * 2);
    expect(onComplete).not.toHaveBeenCalled();
  });
});
