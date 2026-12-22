'use client';

import { forwardRef, useState, useEffect, useRef, useImperativeHandle, useCallback, useMemo } from 'react';
import { motion } from 'framer-motion';
import { AnimationSpeed, PlexItem } from './types';
import { getAnimationDurationMs } from './utils';
import type { SpinAnimationHandle } from './SpinAnimationHandle';

const SEGMENT_COUNT = 8;
const SEGMENT_HEIGHT = 56;
/** The visible window is `h-60`; the pointer sits at its vertical center. */
const WINDOW_HEIGHT = 240;
/** Full passes of the segment list the strip travels before it lands. */
const SPIN_LAPS = 4;
/**
 * The strip starts SPIN_LAPS lists below its resting position, so it needs SPIN_LAPS lists
 * of travel plus enough to fill the window at either end: one extra copy covers that as long
 * as WINDOW_HEIGHT + |targetOffset| fits in one list (240 + 76 <= 448).
 */
const STRIP_COPIES = SPIN_LAPS + 1;

interface WheelAnimationProps {
  result: PlexItem;
  speed: AnimationSpeed;
  reducedMotion: boolean;
  onComplete: () => void;
}

function buildSegments(result: PlexItem) {
  const winnerIndex = 3;
  const placeholders = ['Action', 'Comedy', 'Drama', 'Sci-Fi', 'Horror', 'Romance', 'Thriller', 'Docs'];
  return placeholders.map((label, i) => ({
    label: i === winnerIndex ? result.title : label,
    isWinner: i === winnerIndex,
  }));
}

export const WheelOfFortuneAnimation = forwardRef<SpinAnimationHandle, WheelAnimationProps>(
  function WheelOfFortuneAnimation({ result, speed, reducedMotion, onComplete }, ref) {
    const segments = useMemo(
      () => buildSegments(result),
      [result]
    );
    const winnerIndex = segments.findIndex((s) => s.isWinner);
    const targetOffset = -(winnerIndex * SEGMENT_HEIGHT + SEGMENT_HEIGHT / 2 - WINDOW_HEIGHT / 2);
    const startOffset = targetOffset - SEGMENT_HEIGHT * SEGMENT_COUNT * SPIN_LAPS;
    const strip = useMemo(
      () => Array.from({ length: STRIP_COPIES }, () => segments).flat(),
      [segments]
    );

    const [offset, setOffset] = useState(reducedMotion ? targetOffset : startOffset);
    const [stopped, setStopped] = useState(reducedMotion);
    const completedRef = useRef(false);
    const rafRef = useRef<number | null>(null);

    const finish = useCallback(() => {
      if (completedRef.current) return;
      completedRef.current = true;
      onComplete();
    }, [onComplete]);

    const skip = useCallback(() => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      setOffset(targetOffset);
      setStopped(true);
      finish();
    }, [targetOffset, finish]);

    useImperativeHandle(ref, () => ({ skip, duration: speed }), [skip, speed]);

    useEffect(() => {
      completedRef.current = false;
      if (reducedMotion) {
        setOffset(targetOffset);
        setStopped(true);
        finish();
        return;
      }

      const durationMs = getAnimationDurationMs('wheel', speed);
      setOffset(startOffset);
      const start = performance.now();

      const tick = (now: number) => {
        // rAF timestamps can precede performance.now() taken just before scheduling the first frame.
        const t = Math.min(Math.max((now - start) / durationMs, 0), 1);
        const eased = 1 - Math.pow(1 - t, 4);
        setOffset(startOffset + (targetOffset - startOffset) * eased);
        if (t < 1) {
          rafRef.current = requestAnimationFrame(tick);
        } else {
          setStopped(true);
          finish();
        }
      };

      rafRef.current = requestAnimationFrame(tick);
      return () => {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
      };
    }, [reducedMotion, targetOffset, startOffset, speed, finish]);

    const colors = ['#e11d48', '#2563eb', '#16a34a', '#ca8a04', '#9333ea', '#0891b2', '#ea580c', '#4f46e5'];

    return (
      <div className="flex flex-col items-center" data-animation="wheel">
        <div className="relative w-64 h-60 overflow-hidden rounded-xl border-4 border-yellow-400 bg-gray-900 shadow-2xl">
          <div className="absolute right-0 top-1/2 -translate-y-1/2 z-10 flex justify-end pointer-events-none">
            <div className="w-0 h-0 border-y-[12px] border-r-[18px] border-y-transparent border-r-yellow-300" />
          </div>
          <div
            className="absolute left-0 right-0 transition-none"
            style={{ transform: `translateY(${offset}px)` }}
          >
            {strip.map((seg, i) => (
              <div
                key={i}
                className={`flex items-center justify-center pl-3 pr-6 text-center font-bold text-sm border-b border-black/30
                  ${seg.isWinner && stopped ? 'ring-2 ring-yellow-300 ring-inset' : ''}`}
                style={{
                  height: SEGMENT_HEIGHT,
                  background: colors[i % colors.length],
                  color: '#fff',
                }}
              >
                <span className="line-clamp-2 [overflow-wrap:anywhere]" title={seg.label}>{seg.label}</span>
              </div>
            ))}
          </div>
        </div>
        {/* The title slot is always there (two lines tall), so landing does not re-center the wheel. */}
        <div className="mt-4 h-12 max-w-xs">
          {stopped && (
            <motion.p
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              title={result.title}
              className="text-decidarr-primary font-semibold text-center line-clamp-2 [overflow-wrap:anywhere]"
            >
              {result.title}
            </motion.p>
          )}
        </div>
      </div>
    );
  }
);
