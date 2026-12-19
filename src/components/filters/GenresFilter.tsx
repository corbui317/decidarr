import ScrollFade from './ScrollFade';

interface GenresFilterProps {
  genres: string[];
  selectedGenres: string[];
  onToggleGenre: (genre: string) => void;
}

export default function GenresFilter({
  genres,
  selectedGenres,
  onToggleGenre,
}: GenresFilterProps) {
  if (genres.length === 0) return null;

  return (
    <div>
      <label className="block text-sm font-medium text-gray-400 mb-2">
        Genres
        {selectedGenres.length > 0 && (
          <span className="ml-2 text-decidarr-primary">({selectedGenres.length})</span>
        )}
      </label>
      <ScrollFade>
        {genres.map((genre) => (
          <button
            key={genre}
            type="button"
            onClick={() => onToggleGenre(genre)}
            aria-pressed={selectedGenres.includes(genre)}
            className={`hit-slop px-3 py-1 rounded-full text-sm transition ${
              selectedGenres.includes(genre)
                ? 'bg-decidarr-primary text-decidarr-dark'
                : 'bg-decidarr-dark text-gray-300 hover:text-white'
            }`}
          >
            {genre}
          </button>
        ))}
      </ScrollFade>
    </div>
  );
}
