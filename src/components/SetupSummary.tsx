'use client';

import { ChevronUp } from 'lucide-react';
import type { Filters, MediaType } from '@decidarr/api-contracts';
import { countActiveFilters } from '@/lib/filter-count';
import { formatNumber, pluralNoun } from '@/lib/format';

interface SetupSummaryProps {
  libraryCount: number;
  mediaType: MediaType;
  filters: Filters;
  poolCount: number | null;
  loading: boolean;
  /** Why SPIN is off, when it is. */
  problem?: string;
  onOpen: () => void;
}

/** One line that says what a spin would pick from; tapping it opens libraries and filters. */
export default function SetupSummary({
  libraryCount,
  mediaType,
  filters,
  poolCount,
  loading,
  problem,
  onOpen,
}: SetupSummaryProps) {
  const filterCount = countActiveFilters(filters);
  const parts: string[] = [mediaType === 'movie' ? 'Movies' : 'TV Shows'];
  if (filterCount > 0) parts.push(`${filterCount} ${pluralNoun(filterCount, 'filter')}`);
  if (poolCount !== null && !loading) parts.push(`${formatNumber(poolCount)} ${pluralNoun(poolCount, 'title')}`);

  const text = libraryCount === 0 ? 'Choose a library' : (problem ?? (loading && poolCount === null ? 'Loading...' : parts.join(' · ')));

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      className="mb-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[10px] px-3 text-sm text-decidarr-text-muted active:bg-decidarr-text/5 lg:hidden"
    >
      <span className="font-medium text-decidarr-text">{text}</span>
      <ChevronUp className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}
