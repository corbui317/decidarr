'use client';

import type { AuthUser } from '@/lib/api';
import { usePlexSignIn } from '@/hooks/usePlexSignIn';

interface LoginScreenProps {
  onLoginSuccess: (user: AuthUser, expiresAt: number) => void;
  onReconfigure: () => void;
}

export default function LoginScreen({ onLoginSuccess, onReconfigure }: LoginScreenProps) {
  const { start, waiting, error } = usePlexSignIn(onLoginSuccess, 'Login was not completed');

  return (
    <div className="min-h-dvh flex items-center justify-center bg-decidarr-dark px-4 pt-[max(1rem,env(safe-area-inset-top,0px))] pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
      <div className="w-full max-w-md">
        <div className="bg-decidarr-secondary rounded-2xl shadow-2xl border border-decidarr-border p-8 text-center">
          <div className="text-6xl mb-4">🎰</div>
          <h1 className="text-3xl font-bold text-decidarr-primary mb-1">Decidarr</h1>
          <p className="text-decidarr-text-muted text-sm mb-8">Plex Movie Roulette</p>

          {error && (
            <div className="bg-red-500/10 border border-red-500/50 rounded-lg p-3 mb-4 text-left">
              <p className="text-red-400 text-sm">{error}</p>
            </div>
          )}

          <div className="space-y-3">
            <button
              onClick={start}
              disabled={waiting}
              className="touch-target w-full bg-decidarr-primary text-decidarr-dark font-bold py-3 px-6 rounded-xl
                         hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed
                         flex items-center justify-center gap-2"
            >
              {waiting ? (
                <>
                  <svg className="animate-spin w-5 h-5" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                  Waiting for Plex authorization...
                </>
              ) : (
                'Login with Plex'
              )}
            </button>

            {waiting && (
              <p className="text-decidarr-text-muted text-xs">
                Complete sign-in in the Plex window that opened, then return here.
              </p>
            )}

            <button
              onClick={onReconfigure}
              className="w-full text-decidarr-text-muted hover:text-decidarr-text text-sm py-2 transition-colors"
            >
              Reconfigure server
            </button>
          </div>
        </div>

        <p className="text-center text-decidarr-text-muted text-xs mt-4">
          Multi-user · Sign in with your Plex account
        </p>
      </div>
    </div>
  );
}
