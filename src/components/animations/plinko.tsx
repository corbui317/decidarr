'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import type { OtherTitle } from '@decidarr/api-contracts';
import { AnimationSpeed, PlexItem } from './types';
import { getPosterUrl } from './utils';
import {
  BALL_R,
  BOARD_H,
  BOARD_W,
  PEG_R,
  ROWS,
  SLOT_COUNT,
  pegsInRow,
  planDrop,
} from './plinko-physics';

/** One per slot until the ball lands, short enough for one line in a slot about 49px wide. */
const PHRASES = ['All in', 'Hit me', 'Ante up', 'Lucky 7', 'Aces up', 'Go big', 'Roll ’em'];
const SLOTS_TOP = 356;
const SLOTS_HEIGHT = 76;

const pctX = (x: number) => `${(x / BOARD_W) * 100}%`;
const pctY = (y: number) => `${(y / BOARD_H) * 100}%`;

interface PlinkoAnimationProps {
  result: PlexItem;
  otherTitles?: OtherTitle[];
  /** Draws the winning slot; tests replace it. */
  random?: () => number;
  speed?: AnimationSpeed;
  progress: number;
}

export function PlinkoAnimation({
  result,
  otherTitles = [],
  random = Math.random,
  speed = 'normal',
  progress,
}: PlinkoAnimationProps) {
  const [winnerSlot] = useState(() => Math.floor(random() * SLOT_COUNT));
  const [plan] = useState(() => planDrop(winnerSlot, speed));
  const landed = progress === 1;
  const ball = plan.at(progress * plan.duration);

  // The pick takes the drawn slot; the others fill the rest left to right, leaving any spare ones empty.
  const slots: (OtherTitle | undefined)[] = otherTitles.slice(0, SLOT_COUNT - 1);
  while (slots.length < SLOT_COUNT - 1) slots.push(undefined);
  slots.splice(winnerSlot, 0, result);

  return (
    <div className="flex w-full flex-col items-center" data-animation="plinko">
      <div
        className="relative w-full max-w-[22rem] rounded-xl border-2 border-decidarr-primary bg-decidarr-surface"
        style={{ aspectRatio: `${BOARD_W} / ${BOARD_H}` }}
      >
        {Array.from({ length: ROWS }).map((_, row) =>
          pegsInRow(row).map((peg, col) => (
            <div
              key={`${row}-${col}`}
              className="absolute rounded-full bg-decidarr-text-muted"
              style={{
                left: pctX(peg.x),
                top: pctY(peg.y),
                width: pctX(PEG_R * 2),
                aspectRatio: '1',
                transform: 'translate(-50%, -50%)',
              }}
            />
          ))
        )}

        <motion.div
          data-testid="plinko-ball"
          className="absolute z-10 rounded-full bg-decidarr-primary shadow-lg"
          style={{
            left: pctX(ball.x),
            top: pctY(ball.y),
            width: pctX(BALL_R * 2),
            aspectRatio: '1',
            transform: 'translate(-50%, -50%)',
          }}
        />

        {/* No gap or side inset on the row, so each slot's centre is where slotCentre says. */}
        <div
          className="absolute inset-x-0 flex"
          style={{ top: pctY(SLOTS_TOP), height: pctY(SLOTS_HEIGHT) }}
        >
          {slots.map((item, i) => {
            const poster = item && getPosterUrl(item);
            return (
              <div
                key={i}
                data-testid="plinko-slot"
                className={`relative mx-px flex min-w-0 flex-1 items-start justify-center overflow-hidden rounded pt-1 text-center text-[9px] font-bold leading-tight
                  ${i === winnerSlot && landed ? 'bg-decidarr-primary/40 ring-2 ring-decidarr-primary' : 'bg-decidarr-well'}`}
              >
                {landed ? (
                  poster ? (
                    // eslint-disable-next-line @next/next/no-img-element -- Plex images come from the cookie-authenticated /api/plex/image proxy, which the next/image optimizer cannot fetch
                    <img src={poster} alt={item.title} className="absolute inset-0 h-full w-full rounded object-cover opacity-70" />
                  ) : (
                    // No poster to show: the title stands in for it.
                    item && <span className="relative z-[1] line-clamp-2 break-words text-decidarr-text">{item.title}</span>
                  )
                ) : (
                  // Every slot, not just the pick's: one that stood out would give away where the ball ends.
                  <span className="text-decidarr-text-muted">{PHRASES[i]}</span>
                )}
              </div>
            );
          })}
        </div>
      </div>
      {/* Always there, so landing does not move the board. */}
      <div className="mt-3 h-14 w-full max-w-xs">
        {landed && (
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            title={result.title}
            className="line-clamp-2 text-center text-xl font-bold text-decidarr-primary [overflow-wrap:anywhere]"
          >
            {result.title}
          </motion.p>
        )}
      </div>
    </div>
  );
}
