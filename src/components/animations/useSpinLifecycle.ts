'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** How long the landed frame (winner ring, title) stays on screen before the result card. */
export const LANDING_HOLD_MS = 700;

interface SpinLifecycleOptions {
  durationMs: number;
  reducedMotion: boolean;
  /** Called once: after the landed frame has been held, or at once on skip. */
  onComplete: () => void;
}

/**
 * The life of one Spin animation: the clock, landing, skipping, reduced motion and reporting once.
 * An animation only draws the `progress` it is given, from 0 to 1.
 */
export function useSpinLifecycle({ durationMs, reducedMotion, onComplete }: SpinLifecycleOptions) {
  const [clock, setClock] = useState(0);
  const [skipped, setSkipped] = useState(false);
  const progress = reducedMotion || skipped ? 1 : clock;
  const landed = progress === 1;

  const completedRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    if (landed) return;
    const start = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      // A frame's timestamp can be earlier than `start`, so clamp below as well as above.
      const next = Math.max(0, Math.min((now - start) / durationMs, 1));
      setClock(next);
      if (next < 1) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [landed, durationMs]);

  useEffect(() => {
    if (!landed) return;
    const complete = () => {
      if (completedRef.current) return;
      completedRef.current = true;
      onCompleteRef.current();
    };
    if (skipped) {
      complete();
      return;
    }
    const hold = setTimeout(complete, LANDING_HOLD_MS);
    return () => clearTimeout(hold);
  }, [landed, skipped]);

  const skip = useCallback(() => setSkipped(true), []);

  return { progress, skip };
}
