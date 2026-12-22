'use client';

import { useState, useEffect, useCallback, type ReactNode } from 'react';
import type { SettingsResponse } from '@/lib/api';
import { normalizeUrl } from '@/lib/security/normalize-url';
import { inputClass, inputStyle, labelClass } from '../shared';

export interface IntegrationPanelProps {
  settings: SettingsResponse | null;
  onError: (error: string) => void;
  /** Resolves once the stored settings have been read again. */
  onSuccess: (message: string) => void | Promise<void>;
  onClearMessages: () => void;
}

interface KeyedIntegrationProps extends Omit<IntegrationPanelProps, 'settings'> {
  name: 'Tautulli' | 'Overseerr';
  stored: { url: string | null; hasKey: boolean; keyMasked: string | null; checked: boolean } | null;
  urlPlaceholder: string;
  checkboxId: string;
  checkboxLabel: string;
  checkboxHint?: string;
  /** Resolves to the message to show for a working connection, or null when it does not work. */
  test: (url: string, apiKey: string) => Promise<string | null>;
  /** `apiKey` is undefined when the stored key is to be kept. */
  save: (url: string, apiKey: string | undefined, checked: boolean) => Promise<unknown>;
  summary?: ReactNode;
  children?: ReactNode;
}

const sameAddress = (a: string, b: string) => normalizeUrl(a) === normalizeUrl(b);

/** The settings panel of an integration that is reached with a URL and an API key. */
export default function KeyedIntegration({
  name,
  stored,
  urlPlaceholder,
  checkboxId,
  checkboxLabel,
  checkboxHint,
  test,
  save,
  summary,
  children,
  onError,
  onSuccess,
  onClearMessages,
}: KeyedIntegrationProps) {
  const [busy, setBusy] = useState<'testing' | 'saving' | null>(null);
  const [url, setUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [checked, setChecked] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const storedUrl = stored?.url || '';
  const storedChecked = stored?.checked || false;
  useEffect(() => {
    setUrl(storedUrl);
    setChecked(storedChecked);
  }, [storedUrl, storedChecked]);

  const id = name.toLowerCase();
  const hasUrl = !!url.trim();
  const typedKey = apiKey.trim();
  // The panel keeps a stored key only for the address it was saved for.
  const keepsKey = !!stored?.hasKey && sameAddress(url, storedUrl);
  const canTest = hasUrl && !!typedKey;
  const canSave = hasUrl && (!!typedKey || keepsKey);

  let keyHint: string | null = null;
  if (!hasUrl) {
    if (storedUrl) keyHint = `Enter the ${name} URL to save.`;
  } else if (!typedKey) {
    if (keepsKey) keyHint = 'Type the API key to test the connection.';
    else if (stored?.hasKey) keyHint = 'The URL changed, so enter the API key again to test or save.';
    else keyHint = 'Enter the API key to test or save.';
  }

  const handleTest = useCallback(async () => {
    setBusy('testing');
    onClearMessages();
    try {
      const message = await test(url, apiKey);
      setResult(message === null ? { ok: false, message: 'Connection test failed' } : { ok: true, message });
      if (message === null) onError(`${name} connection test failed`);
    } catch (err) {
      onError(err instanceof Error ? err.message : `Failed to test ${name}`);
      setResult({ ok: false, message: 'Connection test failed' });
    } finally {
      setBusy(null);
    }
  }, [name, url, apiKey, test, onError, onClearMessages]);

  const handleSave = useCallback(async () => {
    setBusy('saving');
    onClearMessages();
    try {
      await save(url, apiKey.trim() ? apiKey : undefined, checked);
      setApiKey('');
      setResult(null);
      // Stay busy until the reload: it resets the fields, so an edit made before it would be undone.
      await onSuccess(`${name} settings saved`);
    } catch (err) {
      onError(err instanceof Error ? err.message : `Failed to save ${name} settings`);
    } finally {
      setBusy(null);
    }
  }, [name, url, apiKey, checked, save, onError, onSuccess, onClearMessages]);

  return (
    <div className="space-y-5">
      {stored?.url && (
        <div className="bg-decidarr-dark/50 rounded-lg p-4 border border-decidarr-border">
          <p className="text-decidarr-text text-sm break-all">
            <span className="text-decidarr-text-muted">URL: </span>
            <strong>{stored.url}</strong>
          </p>
          {stored.hasKey && (
            <p className="text-decidarr-text text-sm mt-1">
              <span className="text-decidarr-text-muted">API Key: </span>
              <strong>{stored.keyMasked}</strong>
            </p>
          )}
          {summary}
        </div>
      )}

      <div>
        <label htmlFor={`${id}-url`} className={labelClass}>{name} URL</label>
        <input
          id={`${id}-url`}
          type="url"
          value={url}
          disabled={busy === 'saving'}
          onChange={(e) => {
            setUrl(e.target.value);
            setResult(null);
          }}
          placeholder={urlPlaceholder}
          className={inputClass}
          style={inputStyle}
        />
      </div>

      <div>
        <label htmlFor={`${id}-api-key`} className={labelClass}>{name} API Key</label>
        <input
          id={`${id}-api-key`}
          type="password"
          value={apiKey}
          onChange={(e) => {
            setApiKey(e.target.value);
            setResult(null);
          }}
          placeholder={keepsKey ? 'Leave blank to keep the stored key' : `Enter ${name} API key`}
          aria-describedby={keyHint ? `${id}-api-key-hint` : undefined}
          className={inputClass}
          style={inputStyle}
        />
        {keyHint && (
          <p id={`${id}-api-key-hint`} className="text-decidarr-text-muted text-xs mt-2">{keyHint}</p>
        )}
      </div>

      <div>
        <label htmlFor={checkboxId} className="flex items-center gap-2 min-h-[44px] cursor-pointer">
          <input
            id={checkboxId}
            type="checkbox"
            checked={checked}
            disabled={busy === 'saving'}
            onChange={(e) => setChecked(e.target.checked)}
            className="rounded border-decidarr-border bg-decidarr-surface text-decidarr-primary focus:ring-decidarr-primary focus:ring-offset-decidarr-dark"
          />
          <span className={labelClass} style={{ marginBottom: 0 }}>{checkboxLabel}</span>
        </label>
        {checkboxHint && <p className="text-decidarr-text-muted text-xs mt-1 ml-6">{checkboxHint}</p>}
      </div>

      {result && (
        <div
          role="status"
          className={`border rounded-lg p-3 ${result.ok ? 'bg-green-500/10 border-green-500/50' : 'bg-red-500/10 border-red-500/50'}`}
        >
          <p className={`text-sm ${result.ok ? 'text-green-400' : 'text-red-400'}`}>{result.message}</p>
        </div>
      )}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={handleTest}
          disabled={busy !== null || !canTest}
          className="flex-1 bg-decidarr-surface text-decidarr-text font-medium py-2 px-4 min-h-[44px] rounded-lg border border-decidarr-border hover:border-decidarr-primary transition-colors disabled:opacity-50"
        >
          {busy === 'testing' ? 'Testing...' : 'Test Connection'}
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={busy !== null || !canSave}
          className="flex-1 bg-decidarr-primary text-black font-medium py-2 px-4 min-h-[44px] rounded-lg hover:opacity-90 transition-opacity disabled:opacity-50"
        >
          {busy === 'saving' ? 'Saving...' : 'Save'}
        </button>
      </div>

      {children}
    </div>
  );
}
