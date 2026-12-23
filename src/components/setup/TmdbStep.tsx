import LoadingSpinner from '../LoadingSpinner';

interface TmdbStepProps {
  error: string | null;
  tmdbApiKey: string;
  onTmdbApiKeyChange: (value: string) => void;
  tmdbValid: boolean | null;
  loading: boolean;
  onBack: () => void;
  onTestTmdb: () => void;
  onComplete: () => void;
}

export default function TmdbStep({
  error,
  tmdbApiKey,
  onTmdbApiKeyChange,
  tmdbValid,
  loading,
  onBack,
  onTestTmdb,
  onComplete,
}: TmdbStepProps) {
  return (
    <div>
      <h2 className="text-2xl font-bold text-decidarr-text mb-2">TMDB Integration</h2>
      <p className="text-decidarr-text-muted text-sm mb-6">
        Optional: Add your TMDB API key for enhanced movie data and ratings.
      </p>

      {error && (
        <div className="bg-decidarr-error/10 border border-decidarr-error/40 rounded-lg p-3 mb-4">
          <p className="text-decidarr-error text-sm">{error}</p>
        </div>
      )}

      <div className="space-y-4">
        <div>
          <label className="block text-decidarr-text text-sm mb-2">
            TMDB API Key <span className="text-decidarr-text-muted">(Optional)</span>
          </label>
          <input
            type="password"
            value={tmdbApiKey}
            onChange={(e) => onTmdbApiKeyChange(e.target.value)}
            placeholder="Enter your TMDB API key"
            className="w-full bg-decidarr-well border border-decidarr-border rounded-[10px] px-4 py-3 text-base text-decidarr-text placeholder-decidarr-text-muted"
          />
        </div>

        {tmdbValid === true && (
          <div className="bg-decidarr-success/10 border border-decidarr-success/40 rounded-lg p-3">
            <p className="text-decidarr-success text-sm">TMDB API key is valid</p>
          </div>
        )}

        <div className="flex space-x-3 pt-4">
          <button
            onClick={onBack}
            className="btn btn-secondary flex-1"
          >
            Back
          </button>
          {tmdbApiKey.trim() && tmdbValid !== true ? (
            <button
              onClick={onTestTmdb}
              disabled={loading}
              className="btn btn-primary flex-1"
            >
              {loading ? <LoadingSpinner size="sm" /> : 'Validate'}
            </button>
          ) : (
            <button
              onClick={onComplete}
              disabled={loading}
              className="btn btn-primary flex-1"
            >
              {loading ? <LoadingSpinner size="sm" /> : tmdbApiKey.trim() ? 'Complete Setup' : 'Skip & Complete'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
