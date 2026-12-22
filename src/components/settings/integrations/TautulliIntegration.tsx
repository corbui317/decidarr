'use client';

import { useState, useCallback } from 'react';
import { settingsApi, tautulliApi } from '@/lib/api';
import KeyedIntegration, { type IntegrationPanelProps } from './KeyedIntegration';
import LoadingSpinner from '@/components/LoadingSpinner';

export default function TautulliIntegration({ settings, ...panel }: IntegrationPanelProps) {
  const [syncingTautulli, setSyncingTautulli] = useState(false);
  const tautulli = settings?.tautulli;
  const { onError, onSuccess, onClearMessages } = panel;

  const test = useCallback(async (url: string, apiKey: string) => {
    const result = await tautulliApi.test(url, apiKey);
    return result.success ? `Connected! Found ${result.users?.length ?? 0} users` : null;
  }, []);

  const save = useCallback(
    (url: string, apiKey: string | undefined, enabled: boolean) =>
      settingsApi.updateSettings({ tautulli: { url, apiKey, enabled } }),
    []
  );

  const handleSyncTautulli = useCallback(async () => {
    setSyncingTautulli(true);
    onClearMessages();
    try {
      await tautulliApi.sync();
      onSuccess('Tautulli watch history synced successfully');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to sync Tautulli';
      onError(message);
    } finally {
      setSyncingTautulli(false);
    }
  }, [onError, onSuccess, onClearMessages]);

  return (
    <KeyedIntegration
      {...panel}
      name="Tautulli"
      stored={tautulli ? { ...tautulli, checked: tautulli.enabled } : null}
      urlPlaceholder="http://192.168.1.100:8181"
      checkboxId="tautulli-enabled"
      checkboxLabel="Enable Tautulli Integration"
      test={test}
      save={save}
      summary={
        <p className="text-decidarr-text-muted text-sm mt-1">
          <span>Status: </span>{tautulli?.enabled ? 'Enabled' : 'Disabled'}
        </p>
      }
    >
      {settings?.tautulli?.enabled && (
        <div>
          <button
            type="button"
            onClick={handleSyncTautulli}
            disabled={syncingTautulli}
            className="w-full bg-decidarr-surface text-decidarr-text font-medium py-2 px-4 min-h-[44px] rounded-lg border border-decidarr-border hover:border-decidarr-primary transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {syncingTautulli && <LoadingSpinner size="sm" />}
            {syncingTautulli ? 'Syncing...' : 'Sync Watch History'}
          </button>
          <p className="text-decidarr-text-muted text-xs mt-2">
            Imports watched status from Tautulli for all Plex users
          </p>
        </div>
      )}
    </KeyedIntegration>
  );
}
