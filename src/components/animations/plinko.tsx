'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import type { OtherTitle } from '@decidarr/api-contracts';
import { PlexItem } from './types';
import { getPosterUrl } from './utils';

const ROWS = 6;
/** One per slot until the ball lands, short enough for one line in a slot 36px wide. */
const PHRASES = ['All in', 'Hit me', 'Ante up', 'Lucky 7', 'Aces up', 'Go big', 'Roll ’em'];
const SLOT_COUNT = PHRASES.length;

/** The horizontal centre of a slot, in % of the board: the slots share its width equally. */
const slotCentre = (slot: number) => ((slot + 0.5) / SLOT_COUNT) * 100;

interface PlinkoAnimationProps {
  result: PlexItem;
  otherTitles?: OtherTitle[];
  /** Draws the winning slot; tests replace it. */
  random?: () => number;
  progress: number;
}

/** The ball's way down to `targetX`: a jittered bounce per row of pegs. */
function ballPath(targetX: number): { x: number; y: number }[] {
  const path = [{ x: 50, y: 4 }];
  let x = 50;
  let y = 8;

  for (let row = 0; row < ROWS; row++) {
    const drift = (Math.random() - 0.5) * 8;
    const towardTarget = (targetX - x) * 0.35;
    x = Math.max(slotCentre(0), Math.min(slotCentre(SLOT_COUNT - 1), x + drift + towardTarget));
    y += 12;
    path.push({ x, y });
  }
  path.push({ x: targetX, y: 92 });
  return path;
}

export function PlinkoAnimation({ result, otherTitles = [], random = Math.random, progress }: PlinkoAnimationProps) {
  const [winnerSlot] = useState(() => Math.floor(random() * SLOT_COUNT));
  const [path] = useState(() => ballPath(slotCentre(winnerSlot)));

  const pathIndex = (1 - Math.pow(1 - progress, 2)) * (path.length - 1);
  const i = Math.floor(pathIndex);
  const frac = pathIndex - i;
  const from = path[i];
  const to = path[Math.min(i + 1, path.length - 1)];
  const ballX = from.x + (to.x - from.x) * frac;
  const ballY = from.y + (to.y - from.y) * frac;
  const landed = progress === 1;

  // The pick takes the drawn slot; the others fill the rest left to right, leaving any spare ones empty.
  const slots: (OtherTitle | undefined)[] = otherTitles.slice(0, SLOT_COUNT - 1);
  while (slots.length < SLOT_COUNT - 1) slots.push(undefined);
  slots.splice(winnerSlot, 0, result);

  return (
    <div className="flex flex-col items-center" data-animation="plinko">
      <div className="relative w-72 h-80 bg-decidarr-surface rounded-xl border-2 border-decidarr-primary p-2">
        {/* Pegs */}
        {Array.from({ length: ROWS }).map((_, row) =>
          Array.from({ length: row + 2 }).map((_, col) => {
            const pegX = 50 + (col - (row + 1) / 2) * 14;
            const pegY = 18 + row * 12;
            return (
              <div
                key={`${row}-${col}`}
                className="absolute w-2 h-2 rounded-full bg-decidarr-text-muted"
                style={{ left: `${pegX}%`, top: `${pegY}%`, transform: 'translate(-50%, -50%)' }}
              />
            );
          })
        )}

        {/* Ball */}
        <motion.div
          data-testid="plinko-ball"
          className="absolute w-5 h-5 rounded-full bg-decidarr-primary shadow-lg z-10"
          style={{
            left: `${ballX}%`,
            top: `${ballY}%`,
            transform: 'translate(-50%, -50%)',
          }}
        />

        {/* Slots: no gap or side inset on the row, so each centre is where slotCentre says. */}
        <div className="absolute bottom-2 left-0 right-0 flex">
          {slots.map((item, i) => {
            const poster = item && getPosterUrl(item);
            return (
              <div
                key={i}
                data-testid="plinko-slot"
                // The title sits at the top of the slot, clear of the ball that comes to rest below it.
                className={`relative flex-1 min-w-0 mx-0.5 h-14 rounded text-[9px] leading-tight font-bold flex items-start justify-center pt-1 text-center overflow-hidden
                  ${i === winnerSlot && landed ? 'bg-decidarr-primary/40 ring-2 ring-decidarr-primary' : 'bg-decidarr-well'}`}
              >
                {poster ? (
                  // eslint-disable-next-line @next/next/no-img-element -- Plex images come from the cookie-authenticated /api/plex/image proxy, which the next/image optimizer cannot fetch
                  <img src={poster} alt="" className={`absolute inset-0 w-full h-full object-cover rounded ${landed ? 'opacity-40' : 'opacity-0'}`} />
                ) : null}
                {landed ? (
                  item && <span className="relative z-[1] text-decidarr-text line-clamp-2 break-words">{item.title}</span>
                ) : (
                  // Every slot, not just the pick's: one that stood out would give away where the ball ends.
                  <span className="text-decidarr-text-muted">{PHRASES[i]}</span>
                )}
              </div>
            );
          })}
        </div>
      </div>
      {landed && (
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          title={result.title}
          className="mt-3 text-decidarr-primary font-semibold text-center max-w-xs mx-auto line-clamp-2 [overflow-wrap:anywhere]"
        >
          {result.title}
        </motion.p>
      )}
    </div>
  );
}
