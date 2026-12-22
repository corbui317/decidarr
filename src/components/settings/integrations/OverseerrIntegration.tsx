'use client';

import { useCallback, useState } from 'react';
import { settingsApi, overseerrApi } from '@/lib/api';
import KeyedIntegration, { type IntegrationPanelProps } from './KeyedIntegration';

export default function OverseerrIntegration({ settings, ...panel }: IntegrationPanelProps) {
  const [version, setVersion] = useState<string | null>(null);
  const overseerr = settings?.overseerr;

  const test = useCallback(async (url: string, apiKey: string) => {
    const result = await overseerrApi.test(url, apiKey);
    if (result.version) setVersion(result.version);
    if (!result.success) return null;
    return result.version ? `Connected to Overseerr ${result.version}` : 'Connection successful!';
  }, []);

  const save = useCallback(
    (url: string, apiKey: string | undefined, filterEnabled: boolean) =>
      settingsApi.updateSettings({ overseerr: { url, apiKey, filterEnabled } }),
    []
  );

  return (
    <KeyedIntegration
      {...panel}
      name="Overseerr"
      stored={overseerr ? { ...overseerr, checked: overseerr.filterEnabled } : null}
      urlPlaceholder="http://192.168.1.100:5055"
      checkboxId="overseerr-filter"
      checkboxLabel="Exclude fully available titles from the spin pool"
      checkboxHint="Only spin items that are not yet available in Overseerr"
      test={test}
      save={save}
      summary={
        version && (
          <p className="text-decidarr-text-muted text-sm mt-1">
            <span>Version: </span>{version}
          </p>
        )
      }
    />
  );
}
