import { Check } from 'lucide-react';

interface QuickFiltersProps {
  unwatchedOnly: boolean;
  onToggleUnwatched: () => void;
}

export default function QuickFilters({
  unwatchedOnly,
  onToggleUnwatched,
}: QuickFiltersProps) {
  return (
    <div className="space-y-2">
      <label className="label">Quick Filters</label>
      <button
        type="button"
        onClick={onToggleUnwatched}
        aria-pressed={unwatchedOnly}
        className={`w-full flex items-center justify-between min-h-[44px] px-3 py-2 rounded-[10px] border text-sm transition-colors ${
          unwatchedOnly
            ? 'bg-decidarr-primary/15 border-decidarr-primary'
            : 'bg-decidarr-well border-transparent hover:border-decidarr-border'
        }`}
      >
        <span className="text-decidarr-text">Only show unwatched</span>
        {unwatchedOnly && <Check className="h-5 w-5 text-decidarr-primary" aria-hidden="true" />}
      </button>
    </div>
  );
}
