'use client';

import LoadingSpinner from './LoadingSpinner';

/** The full-page wait before the app knows who is here, saying so when the server is not answering. */
export default function LoadingScreen({ unreachable }: { unreachable: boolean }) {
  return (
    <div className="min-h-dvh flex flex-col items-center justify-center gap-4 px-4 bg-decidarr-dark">
      <LoadingSpinner size="lg" />
      {unreachable && (
        <p role="status" className="text-decidarr-text-muted text-sm text-center">
          Can&apos;t reach Decidarr. Trying again...
        </p>
      )}
    </div>
  );
}
