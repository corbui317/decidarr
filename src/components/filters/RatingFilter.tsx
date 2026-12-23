import { Award, Clapperboard, Gem, Popcorn, Star, Trophy, Tv, type LucideIcon } from 'lucide-react';

interface RatingCategory {
  id: string;
  name: string;
  icon: string;
}

interface RatingFilterProps {
  ratingCategories: RatingCategory[];
  ratingRange: { min: number; max: number };
  selectedRatingFilter: string | null;
  selectedRatingRange: { min?: number; max?: number } | null;
  dataAvailability: number;
  onToggleRatingFilter: (ratingId: string) => void;
  onUpdateRatingRange: (key: 'min' | 'max', value: string) => void;
}

const RATING_ICONS: Record<string, LucideIcon> = {
  oscar: Trophy,
  emmy: Tv,
  camera: Clapperboard,
  popcorn: Popcorn,
  masks: Gem,
  star: Star,
};

export default function RatingFilter({
  ratingCategories,
  ratingRange,
  selectedRatingFilter,
  selectedRatingRange,
  dataAvailability,
  onToggleRatingFilter,
  onUpdateRatingRange,
}: RatingFilterProps) {
  return (
    <div>
      <label className="label">
        Score Rating
        {dataAvailability < 80 && (
          <span className="ml-2 text-decidarr-warning text-xs" title="Percentage of items with rating data">
            ({dataAvailability}% have data)
          </span>
        )}
      </label>

      {/* Preset options */}
      {ratingCategories.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-3">
          {ratingCategories.map((category) => {
            const Icon = RATING_ICONS[category.icon] ?? Award;
            return (
              <button
                key={category.id}
                type="button"
                onClick={() => onToggleRatingFilter(category.id)}
                aria-pressed={selectedRatingFilter === category.id}
                className="chip hit-slop flex items-center gap-1.5"
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {category.name}
              </button>
            );
          })}
        </div>
      )}

      {/* Custom range */}
      <div className="flex items-center gap-2" role="group" aria-label="Custom score rating range">
        <label htmlFor="filter-rating-min" className="sr-only">Minimum score</label>
        <input
          id="filter-rating-min"
          type="number"
          inputMode="decimal"
          step="0.5"
          min={ratingRange.min}
          max={ratingRange.max}
          placeholder={String(ratingRange.min)}
          value={selectedRatingRange?.min ?? ''}
          onChange={(e) => onUpdateRatingRange('min', e.target.value)}
          className="w-20 px-3 py-2 bg-decidarr-well border border-decidarr-border rounded-[10px]
                   text-decidarr-text text-center text-base min-h-[44px]"
        />
        <span className="text-decidarr-text-muted text-sm">to</span>
        <label htmlFor="filter-rating-max" className="sr-only">Maximum score</label>
        <input
          id="filter-rating-max"
          type="number"
          inputMode="decimal"
          step="0.5"
          min={ratingRange.min}
          max={ratingRange.max}
          placeholder={String(ratingRange.max)}
          value={selectedRatingRange?.max ?? ''}
          onChange={(e) => onUpdateRatingRange('max', e.target.value)}
          className="w-20 px-3 py-2 bg-decidarr-well border border-decidarr-border rounded-[10px]
                   text-decidarr-text text-center text-base min-h-[44px]"
        />
        <span className="text-decidarr-text-muted text-xs">/ 10</span>
      </div>
    </div>
  );
}
