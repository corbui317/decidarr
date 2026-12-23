import LoadingSpinner from "../LoadingSpinner";

interface PlexStepProps {
  error: string | null;
  /** The server gates first-run sign-in with DECIDARR_SETUP_SECRET; only then is the key asked for. */
  setupSecretRequired: boolean;
  setupSecret: string;
  onSetupSecretChange: (value: string) => void;
  plexConnected: boolean;
  plexUsername: string | null;
  loading: boolean;
  onBack: () => void;
  onPlexOAuth: () => void;
  onNext: () => void;
}

export default function PlexStep({
  error,
  setupSecretRequired,
  setupSecret,
  onSetupSecretChange,
  plexConnected,
  plexUsername,
  loading,
  onBack,
  onPlexOAuth,
  onNext,
}: PlexStepProps) {
  return (
    <div>
      <h2 className="text-2xl font-bold text-decidarr-text mb-2">Connect with Plex</h2>
      <p className="text-decidarr-text-muted text-sm mb-6">
        Sign in with your Plex account. You must be the owner of the Plex Media
        Server.
      </p>

      {error && (
        <div className="bg-decidarr-error/10 border border-decidarr-error/40 rounded-lg p-3 mb-4">
          <p className="text-decidarr-error text-sm">{error}</p>
        </div>
      )}

      {setupSecretRequired && (
        <div className="mb-4">
          <label
            htmlFor="setup-secret"
            className="block text-sm text-decidarr-text-muted mb-1"
          >
            Setup key
          </label>
          <input
            id="setup-secret"
            type="password"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={setupSecret}
            onChange={(e) => onSetupSecretChange(e.target.value)}
            aria-describedby="setup-secret-hint"
            className="w-full bg-decidarr-well border border-decidarr-border rounded-[10px] px-4 py-3 text-base text-decidarr-text placeholder-decidarr-text-muted"
          />
          <p id="setup-secret-hint" className="text-decidarr-text-muted text-xs mt-2">
            This is <code className="text-decidarr-text-muted">DECIDARR_SETUP_SECRET</code>{" "}
            from your server&apos;s <code className="text-decidarr-text-muted">.env</code>{" "}
            file. It is only needed once, for this first sign-in.
          </p>
        </div>
      )}

      {plexConnected && plexUsername && (
        <div className="bg-decidarr-success/10 border border-decidarr-success/40 rounded-lg p-3 mb-4">
          <p className="text-decidarr-success text-sm">
            Connected as <strong>{plexUsername}</strong>
          </p>
        </div>
      )}

      <div className="flex space-x-3 pt-4">
        <button
          onClick={onBack}
          className="btn btn-secondary flex-1"
        >
          Back
        </button>
        {!plexConnected ? (
          <button
            onClick={onPlexOAuth}
            disabled={loading}
            className="btn btn-primary flex-1"
          >
            {loading ? <LoadingSpinner size="sm" /> : "Sign in with Plex"}
          </button>
        ) : (
          <button
            onClick={onNext}
            className="btn btn-primary flex-1"
          >
            Next
          </button>
        )}
      </div>
    </div>
  );
}
