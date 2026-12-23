'use client';

import { useState } from 'react';

interface Studios {
  streaming: string[];
  anime: string[];
  traditional: string[];
}

interface StudiosFilterProps {
  popularStudios: Studios;
  libraryStudios: string[];
  selectedStudios: string[];
  dataAvailability: number;
  onToggleStudio: (studio: string) => void;
}

export default function StudiosFilter({
  popularStudios,
  libraryStudios,
  selectedStudios,
  dataAvailability,
  onToggleStudio,
}: StudiosFilterProps) {
  const [studioTab, setStudioTab] = useState<'streaming' | 'anime' | 'traditional' | 'library'>('library');

  // Get current studio list based on tab
  const getCurrentStudios = () => {
    if (studioTab === 'library') return libraryStudios;
    return popularStudios[studioTab] || [];
  };

  const currentStudios = getCurrentStudios();
  const hasLibraryStudios = libraryStudios.length > 0;
  const hasAnyStudios = hasLibraryStudios || popularStudios.streaming.length > 0;

  if (!hasAnyStudios) return null;

  return (
    <div>
      <label className="label">
        Studios / Networks
        {selectedStudios.length > 0 && (
          <span className="ml-2 text-decidarr-primary">({selectedStudios.length})</span>
        )}
        {dataAvailability < 80 && (
          <span className="ml-2 text-decidarr-warning text-xs" title="Percentage of items with studio/network data">
            ({dataAvailability}% have data)
          </span>
        )}
      </label>

      {/* Studio Tabs - only show tabs if we have library studios */}
      {hasLibraryStudios && (
        <div className="segments mb-3">
          <button
            onClick={() => setStudioTab('library')}
            aria-pressed={studioTab === 'library'}
          >
            In Library
          </button>
          <button
            onClick={() => setStudioTab('streaming')}
            aria-pressed={studioTab === 'streaming'}
          >
            Streaming
          </button>
          <button
            onClick={() => setStudioTab('traditional')}
            aria-pressed={studioTab === 'traditional'}
          >
            Studios
          </button>
        </div>
      )}

      {/* Studio List */}
      <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto">
        {currentStudios.length > 0 ? (
          currentStudios.map((studio) => (
            <button
              key={studio}
              type="button"
              onClick={() => onToggleStudio(studio)}
              aria-pressed={selectedStudios.includes(studio)}
              className="chip hit-slop"
            >
              {studio}
            </button>
          ))
        ) : (
          <p className="text-decidarr-text-muted text-xs py-2">
            {studioTab === 'library' ? 'No studios found in selected libraries' : 'No studios available'}
          </p>
        )}
      </div>
    </div>
  );
}
