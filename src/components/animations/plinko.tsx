'use client';

import { forwardRef, useState, useEffect, useRef, useImperativeHandle, useCallback } from 'react';
import { motion } from 'framer-motion';
import type { OtherTitle } from '@decidarr/api-contracts';
import { AnimationSpeed, PlexItem } from './types';
import { getAnimationDurationMs, getPosterUrl } from './utils';
import type { SpinAnimationHandle } from './SpinAnimationHandle';

const ROWS = 6;
const SLOT_COUNT = 7;
/** How long the landed board stays up before the result screen replaces it. */
const LANDED_PAUSE_MS = 1200;

/** The horizontal centre of a slot, in % of the board: the slots share its width equally. */
const slotCentre = (slot: number) => ((slot + 0.5) / SLOT_COUNT) * 100;

interface PlinkoAnimationProps {
  result: PlexItem;
  otherTitles?: OtherTitle[];
  /** Draws the winning slot; tests replace it. */
  random?: () => number;
  speed: AnimationSpeed;
  reducedMotion: boolean;
  onComplete: () => void;
}

export const PlinkoAnimation = forwardRef<SpinAnimationHandle, PlinkoAnimationProps>(
  function PlinkoAnimation(
    { result, otherTitles = [], random = Math.random, speed, reducedMotion, onComplete },
    ref
  ) {
    const [winnerSlot] = useState(() => Math.floor(random() * SLOT_COUNT));
    const [ballX, setBallX] = useState(50);
    const [ballY, setBallY] = useState(4);
    const [landed, setLanded] = useState(false);
    const rafRef = useRef<number | null>(null);

    const skip = useCallback(() => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      setBallX(slotCentre(winnerSlot));
      setBallY(92);
      setLanded(true);
    }, [winnerSlot]);

    useImperativeHandle(ref, () => ({ skip, duration: speed }), [skip, speed]);

    useEffect(() => {
      const targetX = slotCentre(winnerSlot);

      if (reducedMotion) {
        setBallX(targetX);
        setBallY(92);
        setLanded(true);
        return;
      }

      const durationMs = getAnimationDurationMs('plinko', speed);
      const path: { x: number; y: number }[] = [{ x: 50, y: 4 }];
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

      const start = performance.now();

      const tick = (now: number) => {
        // A frame's timestamp can be earlier than `start`, so clamp below as well as above.
        const t = Math.max(0, Math.min((now - start) / durationMs, 1));
        const eased = 1 - Math.pow(1 - t, 2);
        const pathIndex = eased * (path.length - 1);
        const i = Math.floor(pathIndex);
        const frac = pathIndex - i;
        const a = path[i];
        const b = path[Math.min(i + 1, path.length - 1)];
        setBallX(a.x + (b.x - a.x) * frac);
        setBallY(a.y + (b.y - a.y) * frac);

        if (t < 1) {
          rafRef.current = requestAnimationFrame(tick);
        } else {
          setLanded(true);
        }
      };

      rafRef.current = requestAnimationFrame(tick);
      return () => {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
      };
    }, [reducedMotion, speed, winnerSlot]);

    // `landed` turns true only once, so a second Skip or Esc neither restarts the pause nor completes twice.
    useEffect(() => {
      if (!landed) return;
      const timer = setTimeout(onComplete, LANDED_PAUSE_MS);
      return () => clearTimeout(timer);
    }, [landed, onComplete]);

    // The pick takes the drawn slot; the others fill the rest left to right, leaving any spare ones empty.
    const slots: (OtherTitle | undefined)[] = otherTitles.slice(0, SLOT_COUNT - 1);
    while (slots.length < SLOT_COUNT - 1) slots.push(undefined);
    slots.splice(winnerSlot, 0, result);

    return (
      <div className="flex flex-col items-center" data-animation="plinko">
        <div className="relative w-72 h-80 bg-gradient-to-b from-gray-900 to-gray-800 rounded-xl border-2 border-decidarr-primary p-2">
          {/* Pegs */}
          {Array.from({ length: ROWS }).map((_, row) =>
            Array.from({ length: row + 2 }).map((_, col) => {
              const pegX = 50 + (col - (row + 1) / 2) * 14;
              const pegY = 18 + row * 12;
              return (
                <div
                  key={`${row}-${col}`}
                  className="absolute w-2 h-2 rounded-full bg-gray-400"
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
                    ${i === winnerSlot && landed ? 'bg-decidarr-primary/40 ring-2 ring-decidarr-primary' : 'bg-gray-700/80'}`}
                >
                  {poster ? (
                    // eslint-disable-next-line @next/next/no-img-element -- Plex images come from the cookie-authenticated /api/plex/image proxy, which the next/image optimizer cannot fetch
                    <img src={poster} alt="" className="absolute inset-0 w-full h-full object-cover opacity-60 rounded" />
                  ) : null}
                  {item && <span className="relative z-[1] text-white line-clamp-2 break-words">{item.title}</span>}
                </div>
              );
            })}
          </div>
        </div>
        {landed && (
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="mt-3 text-decidarr-primary font-semibold"
          >
            {result.title}
          </motion.p>
        )}
      </div>
    );
  }
);
