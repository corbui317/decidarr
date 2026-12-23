interface YearRangeFilterProps {
  yearRange: { min: number; max: number };
  selectedYearRange: { start?: number; end?: number } | null;
  onUpdateYearRange: (key: 'start' | 'end', value: string) => void;
}

export default function YearRangeFilter({
  yearRange,
  selectedYearRange,
  onUpdateYearRange,
}: YearRangeFilterProps) {
  return (
    <div>
      <span id="year-range-label" className="label">Year Range</span>
      <div className="flex items-center gap-2" role="group" aria-labelledby="year-range-label">
        <label htmlFor="filter-year-start" className="sr-only">Year from</label>
        <input
          id="filter-year-start"
          type="number"
          inputMode="numeric"
          placeholder={String(yearRange.min)}
          value={selectedYearRange?.start || ''}
          onChange={(e) => onUpdateYearRange('start', e.target.value)}
          className="w-24 px-3 py-2 bg-decidarr-well border border-decidarr-border rounded-[10px]
                   text-decidarr-text text-center min-h-[44px]"
        />
        <span className="text-decidarr-text-muted">to</span>
        <label htmlFor="filter-year-end" className="sr-only">Year to</label>
        <input
          id="filter-year-end"
          type="number"
          inputMode="numeric"
          placeholder={String(yearRange.max)}
          value={selectedYearRange?.end || ''}
          onChange={(e) => onUpdateYearRange('end', e.target.value)}
          className="w-24 px-3 py-2 bg-decidarr-well border border-decidarr-border rounded-[10px]
                   text-decidarr-text text-center min-h-[44px]"
        />
      </div>
    </div>
  );
}
