'use client';

import { useMemo } from 'react';
import { motion } from 'framer-motion';
import { PlexItem } from './types';
import { getPosterUrl } from './utils';

const POCKET_COUNT = 12;
const POCKET_COLORS = ['#c41e3a', '#1a1a1a'] as const;

export const ROULETTE_RUN_MS = 5600;

interface RouletteAnimationProps {
  result: PlexItem;
  progress: number;
}

function buildPockets(result: PlexItem) {
  const winnerIndex = Math.floor(POCKET_COUNT / 2);
  const pockets: { label: string; poster: string | null; isWinner: boolean }[] = [];
  for (let i = 0; i < POCKET_COUNT; i++) {
    const isWinner = i === winnerIndex;
    pockets.push({
      label: isWinner ? result.title.slice(0, 8) : `•${i + 1}`,
      poster: isWinner ? getPosterUrl(result) : null,
      isWinner,
    });
  }
  return { pockets, winnerIndex };
}

export function RouletteAnimation({ result, progress }: RouletteAnimationProps) {
  const { pockets, winnerIndex } = useMemo(() => buildPockets(result), [result]);
  const segmentAngle = 360 / POCKET_COUNT;
  const targetRotation = 360 * 5 + (360 - winnerIndex * segmentAngle - segmentAngle / 2);
  const rotation = targetRotation * (1 - Math.pow(1 - progress, 3));
  const stopped = progress === 1;

  return (
    <div className="flex flex-col items-center" data-animation="roulette">
      <div className="relative w-72 h-72 mb-16">
        <div className="absolute -top-2 left-1/2 -translate-x-1/2 z-10 border-x-[11px] border-t-[18px] border-x-transparent border-t-decidarr-text" />
        <motion.div
          className="w-full h-full rounded-full border-4 border-decidarr-primary shadow-2xl overflow-hidden"
          style={{ rotate: rotation }}
        >
          <svg viewBox="0 0 200 200" className="w-full h-full">
            {pockets.map((pocket, i) => {
              const startAngle = (i * segmentAngle - 90) * (Math.PI / 180);
              const endAngle = ((i + 1) * segmentAngle - 90) * (Math.PI / 180);
              const x1 = 100 + 95 * Math.cos(startAngle);
              const y1 = 100 + 95 * Math.sin(startAngle);
              const x2 = 100 + 95 * Math.cos(endAngle);
              const y2 = 100 + 95 * Math.sin(endAngle);
              const largeArc = segmentAngle > 180 ? 1 : 0;
              const color = POCKET_COLORS[i % 2];
              return (
                <g key={i}>
                  <path
                    d={`M 100 100 L ${x1} ${y1} A 95 95 0 ${largeArc} 1 ${x2} ${y2} Z`}
                    fill={color}
                    stroke={pocket.isWinner && stopped ? 'var(--decidarr-primary)' : '#333'}
                    strokeWidth={pocket.isWinner && stopped ? 3 : 1}
                  />
                  {pocket.poster ? (
                    <image
                      href={pocket.poster}
                      x={75}
                      y={30}
                      width={50}
                      height={50}
                      // Loaded from the start, but shown only once the wheel has stopped on it.
                      opacity={stopped ? 1 : 0}
                      transform={`rotate(${i * segmentAngle + segmentAngle / 2} 100 100)`}
                      clipPath="circle(50% at 50% 50%)"
                    />
                  ) : null}
                </g>
              );
            })}
            <circle cx="100" cy="100" r="18" fill="var(--decidarr-surface)" stroke="var(--decidarr-primary)" strokeWidth="2" />
          </svg>
        </motion.div>
        {stopped && (
          <div className="absolute -bottom-14 left-0 right-0 flex justify-center pointer-events-none">
            <motion.div
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              title={result.title}
              className="max-w-xs line-clamp-2 text-center [overflow-wrap:anywhere]
                         text-decidarr-primary font-bold text-sm"
            >
              {result.title}
            </motion.div>
          </div>
        )}
      </div>
    </div>
  );
}
