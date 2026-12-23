'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useApp } from '@/context/AppContext';
import SetupWizard from '@/components/SetupWizard';
import LoginScreen from '@/components/LoginScreen';
import LoadingScreen from '@/components/LoadingScreen';
import LoadingSpinner from '@/components/LoadingSpinner';

export default function Home() {
  const { isAuthenticated, loading: authLoading, unreachable, login, setAuthenticatedUser } = useAuth();
  const { configured, status, loading: appLoading, unreachable: statusUnreachable, checkStatus } = useApp();
  const router = useRouter();
  const [showReconfigure, setShowReconfigure] = useState(false);

  useEffect(() => {
    if (appLoading || authLoading) return;

    if (configured && isAuthenticated) {
      router.replace('/dashboard');
    }
    // If configured but not authenticated → LoginScreen will be shown
    // If not configured → SetupWizard will be shown
  }, [isAuthenticated, authLoading, appLoading, configured, router]);

  // Show full-page loading while checking initial state
  if (appLoading || authLoading) {
    return <LoadingScreen unreachable={unreachable || statusUnreachable} />;
  }

  // App is not configured (or user wants to reconfigure) — show setup wizard
  if (!configured || showReconfigure) {
    return (
      <SetupWizard
        setupSecretRequired={status?.setupSecretRequired ?? false}
        onComplete={async () => {
          setShowReconfigure(false);
          // Refresh status so configured=true, then re-check auth for the new cookie
          await checkStatus();
          await login();
          router.push('/dashboard');
        }}
      />
    );
  }

  // App is configured but session is expired/missing — show login screen
  if (!isAuthenticated) {
    return (
      <LoginScreen
        onLoginSuccess={(authUser, expiresAt) => {
          setAuthenticatedUser(authUser, expiresAt);
          router.replace('/dashboard');
        }}
        onReconfigure={() => {
          setShowReconfigure(true);
        }}
      />
    );
  }

  // Configured and authenticated — spinner while redirect fires
  return (
    <div className="min-h-dvh flex items-center justify-center bg-decidarr-dark">
      <LoadingSpinner size="lg" />
    </div>
  );
}
