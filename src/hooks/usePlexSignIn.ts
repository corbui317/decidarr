'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { authApi, formatPlexLoginError, type AuthUser } from '@/lib/api';

const POLL_INTERVAL_MS = 2000;
const POLL_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * The web side of a Plex sign-in: opens the Plex window, asks every 2 seconds whether it was
 * approved (one question at a time), and gives up after 10 minutes. Starting again or leaving
 * the screen ends the earlier attempt, and nothing it answers later counts.
 */
export function usePlexSignIn(
  onSignedIn: (user: AuthUser, expiresAt: number) => void,
  refusedMessage: string
) {
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const attempt = useRef(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const stop = useCallback(() => {
    attempt.current += 1;
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }, []);

  useEffect(() => stop, [stop]);

  const start = async () => {
    stop();
    const mine = attempt.current;
    setWaiting(true);
    setError(null);

    const finish = (message: string | null) => {
      stop();
      setError(message);
      setWaiting(false);
    };

    try {
      const { authUrl, state } = await authApi.startPlexLogin();
      if (mine !== attempt.current) return;
      window.open(authUrl, '_blank', 'noopener,noreferrer');

      const poll = async () => {
        try {
          const result = await authApi.pollPlexLogin(state);
          if (mine !== attempt.current) return;
          if (!result.authorized) {
            timers.current[1] = setTimeout(poll, POLL_INTERVAL_MS);
          } else if (result.success && result.user) {
            finish(null);
            onSignedIn(result.user, result.expiresAt!);
          } else {
            finish(result.error || refusedMessage);
          }
        } catch (err) {
          if (mine === attempt.current) finish(formatPlexLoginError(err));
        }
      };

      timers.current = [
        setTimeout(() => finish('Plex authorization expired, please try again.'), POLL_TIMEOUT_MS),
        setTimeout(poll, POLL_INTERVAL_MS),
      ];
    } catch (err) {
      if (mine === attempt.current) finish(formatPlexLoginError(err));
    }
  };

  /** Gives up the current attempt, for a screen that moves on without unmounting. */
  const cancel = () => {
    stop();
    setWaiting(false);
    setError(null);
  };

  return { start, cancel, waiting, error };
}
