'use client';

import { useState } from 'react';
import { settingsApi, setStoredSetupSecret, LOGIN_ERROR_MESSAGES } from '@/lib/api';
import { usePlexSignIn } from '@/hooks/usePlexSignIn';
import StepIndicator from './setup/StepIndicator';
import WelcomeStep from './setup/WelcomeStep';
import PlexStep from './setup/PlexStep';
import TmdbStep from './setup/TmdbStep';
import CompleteStep from './setup/CompleteStep';

interface SetupWizardProps {
  onComplete: () => void;
  /** From GET /api/settings/status: the server wants DECIDARR_SETUP_SECRET before the first sign-in. */
  setupSecretRequired: boolean;
}

type Step = 'welcome' | 'plex' | 'tmdb' | 'complete';

export default function SetupWizard({ onComplete, setupSecretRequired }: SetupWizardProps) {
  const [step, setStep] = useState<Step>('welcome');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [plexConnected, setPlexConnected] = useState(false);
  const [plexUsername, setPlexUsername] = useState<string | null>(null);
  const [tmdbApiKey, setTmdbApiKey] = useState('');
  const [tmdbValid, setTmdbValid] = useState<boolean | null>(null);
  const [setupSecret, setSetupSecret] = useState('');
  const [setupSecretError, setSetupSecretError] = useState<string | null>(null);

  const plexSignIn = usePlexSignIn((user) => {
    // Setup is complete once the owner signs in, so the key is never needed again.
    setStoredSetupSecret('');
    setPlexConnected(true);
    setPlexUsername(user.username);
    setError(null);
    setStep('tmdb');
  }, 'Plex sign-in failed');

  const handlePlexOAuth = () => {
    // Always store what is typed now, empty included, so an earlier key is never sent instead.
    setStoredSetupSecret(setupSecretRequired ? setupSecret : '');
    if (setupSecretRequired && !setupSecret.trim()) {
      plexSignIn.cancel();
      setSetupSecretError(LOGIN_ERROR_MESSAGES.SETUP_SECRET_MISSING);
      return;
    }
    setSetupSecretError(null);
    plexSignIn.start();
  };

  const handleTestTmdb = async () => {
    if (!tmdbApiKey.trim()) {
      setTmdbValid(null);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const result = await settingsApi.testTmdb(tmdbApiKey.trim());
      setTmdbValid(result.valid);
      if (!result.valid) {
        setError(result.error || 'Invalid TMDB API key');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to validate TMDB key');
      setTmdbValid(false);
    } finally {
      setLoading(false);
    }
  };

  const handleComplete = async () => {
    setLoading(true);
    setError(null);

    try {
      if (tmdbApiKey.trim()) {
        await settingsApi.setup({ tmdbApiKey: tmdbApiKey.trim() });
      }
      setStep('complete');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Setup failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh stage flex items-center justify-center px-4 pt-[max(1rem,env(safe-area-inset-top,0px))] pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
      {/* Fixed minimum height (the tallest step) so the centered card does not hop between steps. */}
      <div className="max-w-md w-full min-h-[33rem] flex flex-col justify-center bg-decidarr-secondary rounded-2xl border border-decidarr-border shadow-2xl p-6 sm:p-8">
        <StepIndicator currentStep={step} />

        {step === 'welcome' && (
          <WelcomeStep onGetStarted={() => setStep('plex')} />
        )}

        {step === 'plex' && (
          <PlexStep
            error={setupSecretError ?? plexSignIn.error}
            setupSecretRequired={setupSecretRequired}
            setupSecret={setupSecret}
            onSetupSecretChange={(value) => {
              setSetupSecret(value);
              setSetupSecretError(null);
            }}
            plexConnected={plexConnected}
            plexUsername={plexUsername}
            loading={plexSignIn.waiting}
            onBack={() => {
              plexSignIn.cancel();
              setStep('welcome');
            }}
            onPlexOAuth={handlePlexOAuth}
            onNext={() => setStep('tmdb')}
          />
        )}

        {step === 'tmdb' && (
          <TmdbStep
            error={error}
            tmdbApiKey={tmdbApiKey}
            onTmdbApiKeyChange={(value) => {
              setTmdbApiKey(value);
              setTmdbValid(null);
              setError(null);
            }}
            tmdbValid={tmdbValid}
            loading={loading}
            onBack={() => setStep('plex')}
            onTestTmdb={handleTestTmdb}
            onComplete={handleComplete}
          />
        )}

        {step === 'complete' && (
          <CompleteStep onStartExploring={onComplete} />
        )}
      </div>
    </div>
  );
}
