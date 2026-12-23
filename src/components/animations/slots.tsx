'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { AnimationSpeed } from './types';
import { getAnimationDurationMs } from './utils';

const SLOT_ICONS = ['🏆', '📺', '🍿', '🎬', '🎭'];

/** How far apart the reels come to rest, left to right. */
const REEL_STOP_MS = 200;
const REELS = [0, 1, 2];
/** Icons each reel cycles through; long enough that a repeat does not show. */
const STRIP_LENGTH = 32;

/** The reels spin together for this long, then stop one by one. */
function spinMs(speed: AnimationSpeed): number {
  return Math.max(getAnimationDurationMs('slots', speed) - 600, 400);
}

/** The whole run, to the last reel stopping. */
export function getSlotsRunMs(speed: AnimationSpeed): number {
  return spinMs(speed) + REEL_STOP_MS * (REELS.length - 1);
}

const randomIcon = () => SLOT_ICONS[Math.floor(Math.random() * SLOT_ICONS.length)];

interface SlotsAnimationProps {
  speed: AnimationSpeed;
  progress: number;
}

export function SlotsAnimation({ speed, progress }: SlotsAnimationProps) {
  const [strips] = useState(() =>
    REELS.map(() => [SLOT_ICONS[0], ...Array.from({ length: STRIP_LENGTH - 1 }, randomIcon)])
  );
  const [landedIcons] = useState(() => REELS.map(randomIcon));

  const elapsed = progress * getSlotsRunMs(speed);
  const spinning = progress < 1;
  const displayIcons = REELS.map((reel) => {
    if (!spinning || elapsed >= spinMs(speed) + reel * REEL_STOP_MS) return landedIcons[reel];
    const step = Math.floor(Math.min(elapsed, spinMs(speed)) / (80 + reel * 20));
    return strips[reel][step % STRIP_LENGTH];
  });

  return (
    <div className="flex flex-col items-center" data-animation="slots">
      <div className="relative">
        <div
          className="absolute -top-4 left-1/2 -translate-x-1/2 bg-decidarr-primary
                      px-6 py-1 rounded-t-lg text-decidarr-on-primary font-display font-bold text-sm whitespace-nowrap"
        >
          {spinning ? 'Let it ride' : 'Jackpot!'}
        </div>
        <div
          className="bg-decidarr-surface rounded-2xl p-4 sm:p-6
                      border-4 border-decidarr-primary shadow-2xl"
        >
          <div className="flex gap-2 bg-decidarr-dark rounded-xl p-3 sm:p-4 mb-4">
            {displayIcons.map((icon, index) => (
              <div
                key={index}
                className={`w-20 h-24 bg-gradient-to-b from-[#fffaf0] to-[#d9cfbd]
                          rounded-lg flex items-center justify-center text-5xl
                          shadow-inner border-2 border-[#b8ac96]
                          ${spinning ? 'animate-pulse' : ''}`}
              >
                <motion.span
                  key={`${index}-${icon}`}
                  initial={spinning ? { y: -20, opacity: 0 } : false}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ duration: 0.1 }}
                >
                  {icon}
                </motion.span>
              </div>
            ))}
          </div>
          <div className="flex justify-center gap-2 mb-4">
            {[...Array(7)].map((_, i) => (
              <div
                key={i}
                className={`w-3 h-3 rounded-full ${
                  spinning
                    ? i % 2 === 0
                      ? 'bg-decidarr-primary animate-pulse'
                      : 'bg-decidarr-accent animate-pulse'
                    : 'bg-decidarr-border'
                }`}
                style={{ animationDelay: `${i * 100}ms` }}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
