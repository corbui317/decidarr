import { displayContentRating } from '@/lib/format';

interface ContentRatingFilterProps {
  contentRatings: string[];
  selectedContentRatings: string[];
  dataAvailability: number;
  onToggleContentRating: (rating: string) => void;
}

export default function ContentRatingFilter({
  contentRatings,
  selectedContentRatings,
  dataAvailability,
  onToggleContentRating,
}: ContentRatingFilterProps) {
  if (contentRatings.length === 0) return null;

  return (
    <div>
      <label className="label">
        Age Rating
        {selectedContentRatings.length > 0 && (
          <span className="ml-2 text-decidarr-primary">({selectedContentRatings.length})</span>
        )}
        {dataAvailability < 80 && (
          <span className="ml-2 text-decidarr-warning text-xs" title="Percentage of items with age rating data">
            ({dataAvailability}% have data)
          </span>
        )}
      </label>
      <div className="flex flex-wrap gap-2">
        {contentRatings.map((rating) => (
          <button
            key={rating}
            type="button"
            onClick={() => onToggleContentRating(rating)}
            aria-pressed={selectedContentRatings.includes(rating)}
            className="chip hit-slop"
          >
            {displayContentRating(rating)}
          </button>
        ))}
      </div>
    </div>
  );
}
