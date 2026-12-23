import { PlexCollection } from '@/lib/api';

import { formatCount } from '@/lib/format';
import ScrollFade from './ScrollFade';

interface CollectionsFilterProps {
  collections: PlexCollection[];
  selectedCollections: string[];
  onToggleCollection: (ratingKey: string) => void;
}

export default function CollectionsFilter({
  collections,
  selectedCollections,
  onToggleCollection,
}: CollectionsFilterProps) {
  if (collections.length === 0) return null;

  return (
    <div>
      <label className="label">
        Collections
        {selectedCollections.length > 0 && (
          <span className="ml-2 text-decidarr-primary">({selectedCollections.length})</span>
        )}
      </label>
      <ScrollFade>
        {collections.map((collection) => (
          <button
            key={collection.ratingKey}
            type="button"
            onClick={() => onToggleCollection(collection.ratingKey)}
            aria-pressed={selectedCollections.includes(collection.ratingKey)}
            className="chip hit-slop"
            title={formatCount(collection.childCount, 'item')}
          >
            {collection.title}
          </button>
        ))}
      </ScrollFade>
    </div>
  );
}
