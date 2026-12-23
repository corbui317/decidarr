'use client';

import type { AuthUser } from '@/lib/api';
import { LoaderCircle } from 'lucide-react';
import Logo from '@/components/Logo';
import { usePlexSignIn } from '@/hooks/usePlexSignIn';

interface LoginScreenProps {
  onLoginSuccess: (user: AuthUser, expiresAt: number) => void;
  onReconfigure: () => void;
}

export default function LoginScreen({ onLoginSuccess, onReconfigure }: LoginScreenProps) {
  const { start, waiting, error } = usePlexSignIn(onLoginSuccess, 'Login was not completed');

  return (
    <div className="min-h-dvh flex items-center justify-center stage px-4 pt-[max(1rem,env(safe-area-inset-top,0px))] pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
      <div className="w-full max-w-md">
        <div className="bg-decidarr-secondary rounded-2xl shadow-2xl border border-decidarr-border p-8 text-center">
          <Logo className="mx-auto mb-4 h-16 w-16" />
          <h1 className="font-display text-3xl font-extrabold mb-1">Decidarr</h1>
          <p className="text-decidarr-text-muted text-sm mb-8">Plex Movie Roulette</p>

          {error && (
            <div className="bg-decidarr-error/10 border border-decidarr-error/40 rounded-lg p-3 mb-4 text-left">
              <p className="text-decidarr-error text-sm">{error}</p>
            </div>
          )}

          <div className="space-y-3">
            <button
              onClick={start}
              disabled={waiting}
              className="btn btn-primary w-full"
            >
              {waiting ? (
                <>
                  <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" />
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
