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
      <label className="label">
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
            className="chip hit-slop"
          >
            {genre}
          </button>
        ))}
      </ScrollFade>
    </div>
  );
}
