import type { Filters } from '@decidarr/api-contracts';

/** How many kinds of filter are switched on. */
export function countActiveFilters(filters: Filters): number {
  return [
    filters.genres.length > 0,
    filters.yearRange?.start || filters.yearRange?.end,
    filters.contentRatings.length > 0,
    filters.studios.length > 0,
    filters.ratingRange?.min !== undefined || filters.ratingRange?.max !== undefined,
    filters.ratingFilter,
    filters.unwatchedOnly,
    (filters.collections || []).length > 0,
  ].filter(Boolean).length;
}
