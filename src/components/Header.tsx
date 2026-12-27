'use client';

import { useState, useCallback } from 'react';
import { useAuth } from '@/context/AuthContext';
import { History, Settings } from 'lucide-react';
import Logo from './Logo';
import SettingsModal from './SettingsModal';

interface HeaderProps {
  /** Phones only: opens Recent Spins. */
  onOpenHistory?: () => void;
  /** Phones only: the machine has the whole screen while it runs. */
  hiddenOnPhone?: boolean;
}

export default function Header({ onOpenHistory, hiddenOnPhone }: HeaderProps = {}) {
  const { user, logout } = useAuth();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const handleOpenSettings = useCallback(() => {
    setSettingsOpen(true);
  }, []);

  const handleCloseSettings = useCallback(() => {
    setSettingsOpen(false);
  }, []);

  const handleLogout = useCallback(async () => {
    if (loggingOut) return;
    
    setLoggingOut(true);
    
    try {
      await logout();
    } catch (err) {
      // Force redirect anyway to ensure user can get to a clean state
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full reload clears all client state
      window.location.href = '/';
    }
  }, [logout, loggingOut]);

  return (
    <>
      <header className={`bg-decidarr-secondary border-b border-decidarr-border sticky top-0 z-50 pt-safe ${hiddenOnPhone ? 'max-lg:hidden' : ''}`}>
        <div className="max-w-7xl mx-auto px-4 py-2 sm:py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <Logo className="h-9 w-9" />
            <div className="min-w-0">
              <h1 className="font-display text-lg sm:text-xl font-bold truncate">Decidarr</h1>
              <p className="text-xs text-decidarr-text-muted hidden sm:block">Plex Movie Roulette</p>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0">
            {user && (
              <span
                title={(user as { username?: string }).username}
                className="text-sm text-decidarr-text hidden sm:inline max-w-[8rem] truncate"
              >
                {(user as { username?: string }).username}
              </span>
            )}

            {onOpenHistory && (
              <button
                onClick={onOpenHistory}
                className="btn btn-ghost w-11 !px-0 lg:hidden"
                title="Recent spins"
                type="button"
                aria-label="Recent spins"
              >
                <History className="h-5 w-5" aria-hidden="true" />
              </button>
            )}

            {/* Settings button */}
            <button
              onClick={handleOpenSettings}
              className="btn btn-ghost w-11 !px-0"
              title="Settings"
              type="button"
              aria-label="Settings"
            >
              <Settings className="h-5 w-5" aria-hidden="true" />
            </button>

            <button
              onClick={handleLogout}
              disabled={loggingOut}
              type="button"
              className="btn btn-ghost !px-3 text-sm max-lg:hidden"
            >
              {loggingOut ? 'Logging out...' : 'Logout'}
            </button>
          </div>
        </div>
      </header>

      <SettingsModal
        isOpen={settingsOpen}
        onClose={handleCloseSettings}
      />
    </>
  );
}
