'use client';

import { motion, useReducedMotion } from 'framer-motion';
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
    <div className="flex flex-col items-center">
      {loading ? (
        <div className="flex flex-col items-center justify-center min-h-[280px] gap-4">
          <LoadingSpinner size="lg" />
          <p className="text-gray-400 animate-pulse">Finding your pick...</p>
        </div>
      ) : (
        <motion.button
          onClick={handleClick}
          disabled={disabled}
          whileHover={!disabled && !reduceMotion ? { scale: 1.05 } : {}}
          whileTap={!disabled && !reduceMotion ? { scale: 0.95 } : {}}
          aria-label="Spin for a random pick"
          className={`relative overflow-hidden rounded-full touch-target
                    ${disabled ? 'bg-gray-700 cursor-not-allowed' : 'bg-gradient-to-r from-decidarr-primary to-decidarr-accent cursor-pointer'}`}
        >
          <div
            className={`px-10 sm:px-12 py-3 sm:py-4 font-bold text-lg sm:text-xl
                        ${disabled ? 'text-gray-500' : 'text-decidarr-dark'}`}
          >
            SPIN!
          </div>
          {!disabled && (
            <div
              className="absolute inset-0 bg-gradient-to-r from-transparent
                          via-white/30 to-transparent -translate-x-full
                          animate-[shimmer_2s_infinite] motion-reduce:animate-none"
            />
          )}
        </motion.button>
      )}

      {/* One reserved hint slot (two lines): the label under SPIN changes as the pool count
          arrives, and the button must not move when it does. */}
      {!loading && (
        <div className="mt-4 min-h-10 text-sm text-center">
          {disabled ? (
            <p className="text-gray-500">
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
              <p className="text-gray-400">
                <span className="text-decidarr-primary font-bold">{formatNumber(poolCount)}</span>{' '}
                {pluralNoun(poolCount, 'item')} in pool
              </p>
            )
          )}
        </div>
      )}
    </div>
  );
}
