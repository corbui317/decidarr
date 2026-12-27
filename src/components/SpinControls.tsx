'use client';

import { motion, useReducedMotion } from 'framer-motion';
import { EASE_OUT } from '@/lib/motion';
import LoadingSpinner from './LoadingSpinner';
import { formatNumber, pluralNoun } from '@/lib/format';

interface SpinControlsProps {
  onSpin: () => void;
  loading: boolean;
  disabled: boolean;
  disabledReason?: 'no_library' | 'empty_pool' | 'empty_library' | 'loading';
  poolCount?: number | null;
}

export default function SpinControls({
  onSpin,
  loading,
  disabled,
  disabledReason,
  poolCount,
}: SpinControlsProps) {
  const reduceMotion = useReducedMotion();

  const handleClick = () => {
    if (!disabled && !loading) {
      onSpin();
    }
  };

  return (
    <div className="flex w-full flex-col-reverse items-center lg:w-auto lg:flex-col">
      {loading ? (
        <div className="flex h-16 items-center justify-center gap-4 lg:h-52 lg:flex-col">
          <LoadingSpinner size="lg" />
          <p className="text-decidarr-text-muted">Place your bets...</p>
        </div>
      ) : (
        <motion.button
          onClick={handleClick}
          disabled={disabled}
          whileHover={!disabled && !reduceMotion ? { scale: 1.02 } : {}}
          whileTap={!disabled && !reduceMotion ? { scale: 0.97 } : {}}
          transition={{ duration: 0.16, ease: EASE_OUT }}
          aria-label="Spin for a random pick"
          className="spin-button touch-target font-display"
        >
          SPIN
        </motion.button>
      )}

      {/* One reserved hint slot: the label by SPIN changes as the pool count arrives, and the
          button must not move when it does. */}
      <div className="mb-2 min-h-5 text-center text-sm text-decidarr-text-muted max-lg:hidden lg:mb-0 lg:mt-6 lg:min-h-10 lg:text-base">
        {loading ? null : disabled ? (
          <p>
            {disabledReason === 'empty_pool'
              ? 'No items match your current filters'
              : disabledReason === 'empty_library'
                ? 'The selected library has no titles'
                : disabledReason === 'loading'
                  ? 'Loading...'
                  : 'Select at least one library to spin'}
          </p>
        ) : (
          poolCount !== null &&
          poolCount !== undefined &&
          poolCount > 0 && (
            <p>
              <span className="font-bold tabular-nums text-decidarr-text">{formatNumber(poolCount)}</span>{' '}
              {pluralNoun(poolCount, 'item')} in pool
            </p>
          )
        )}
      </div>
    </div>
  );
}
