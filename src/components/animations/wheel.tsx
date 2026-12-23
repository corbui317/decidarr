'use client';

import { useMemo } from 'react';
import { motion } from 'framer-motion';
import { PlexItem } from './types';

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
  progress: number;
}

function buildSegments(result: PlexItem) {
  const winnerIndex = 3;
  const placeholders = ['Action', 'Comedy', 'Drama', 'Sci-Fi', 'Horror', 'Romance', 'Thriller', 'Docs'];
  return placeholders.map((label, i) => ({
    label: i === winnerIndex ? result.title : label,
    isWinner: i === winnerIndex,
  }));
}

export function WheelOfFortuneAnimation({ result, progress }: WheelAnimationProps) {
  const segments = useMemo(() => buildSegments(result), [result]);
  const winnerIndex = segments.findIndex((s) => s.isWinner);
  const targetOffset = -(winnerIndex * SEGMENT_HEIGHT + SEGMENT_HEIGHT / 2 - WINDOW_HEIGHT / 2);
  const startOffset = targetOffset - SEGMENT_HEIGHT * SEGMENT_COUNT * SPIN_LAPS;
  const strip = useMemo(
    () => Array.from({ length: STRIP_COPIES }, () => segments).flat(),
    [segments]
  );
  const offset = startOffset + (targetOffset - startOffset) * (1 - Math.pow(1 - progress, 4));
  const stopped = progress === 1;

  return (
    <div className="flex flex-col items-center" data-animation="wheel">
      <div className="relative w-64 h-60 overflow-hidden rounded-xl border-4 border-decidarr-primary bg-decidarr-surface shadow-2xl">
        <div className="absolute right-0 top-1/2 -translate-y-1/2 z-10 flex justify-end pointer-events-none">
          <div className="w-0 h-0 border-y-[12px] border-r-[18px] border-y-transparent border-r-decidarr-text" />
        </div>
        <div
          className="absolute left-0 right-0 transition-none"
          style={{ transform: `translateY(${offset}px)` }}
        >
          {strip.map((seg, i) => (
            <div
              key={i}
              className={`flex items-center justify-center pl-3 pr-6 text-center font-bold text-sm ${seg.isWinner && stopped ? 'bg-decidarr-primary text-decidarr-on-primary' : i % 2 ? 'bg-decidarr-spin text-decidarr-on-spin' : 'bg-decidarr-surface text-decidarr-text'}
                ${seg.isWinner && stopped ? 'ring-2 ring-decidarr-text ring-inset' : ''}`}
              style={{ height: SEGMENT_HEIGHT }}
            >
              {/* The pick stays a secret until the wheel stops on it. */}
              <span className="line-clamp-2 [overflow-wrap:anywhere]">{seg.isWinner && !stopped ? '?' : seg.label}</span>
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
