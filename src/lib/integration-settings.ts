import type { SettingsResponse, SettingsUpdateBody } from '@decidarr/api-contracts';
import { findCredentialsNeedingReentry } from '@/lib/migrate';
import type { ISettings } from '@/lib/models/Settings';
import type { Json } from '@/lib/request/reply';
import { DomainError } from '@/lib/request/errors';
import { assertSafeServiceUrl } from '@/lib/security/service-url';

/**
 * The install's integrations (Plex, TMDb, Tautulli, Overseerr): how their settings are read,
 * updated and shown. The key mask is made and recognized only here.
 */

const MASK = '****';
const STALE_UNAVAILABLE = 'Overseerr is unavailable. Using the last cached availability data.';
const STALE_SYNC_FAILED = 'The last Overseerr sync failed. Using the last cached availability data.';

/** The first and last four characters of a secret, enough to recognize it. */
const maskKey = (key: string | null): string | null => {
  if (!key) return null;
  if (key.length <= 8) return MASK;
  return key.substring(0, 4) + MASK + key.substring(key.length - 4);
};

export const tmdbApiKey = (settings: ISettings) => settings.getDecryptedTmdbKey();

export const tautulliConfig = (settings: ISettings) => ({
  url: settings.tautulliUrl || null,
  apiKey: settings.getDecryptedTautulliKey(),
  enabled: settings.tautulliEnabled,
});

export function overseerrConfig(settings: ISettings) {
  const url = settings.overseerrUrl || null;
  const apiKey = settings.getDecryptedOverseerrKey();
  return {
    url,
    apiKey,
    filterEnabled: settings.overseerrFilterEnabled ?? false,
    configured: !!(url && apiKey),
    lastSyncAt: settings.overseerrLastSyncAt || null,
    lastSyncOk: settings.overseerrLastSyncOk ?? true,
  };
}

/** The warning beside a Pool count built on old Overseerr data. */
export function overseerrPoolWarning(settings: ISettings): string | null {
  const { configured, filterEnabled, lastSyncOk } = overseerrConfig(settings);
  return configured && filterEnabled && !lastSyncOk ? STALE_UNAVAILABLE : null;
}

/** The warning for a configured Overseerr, given whether it answers right now. */
export function overseerrStatusWarning(settings: ISettings, reachable: boolean): string | null {
  const { filterEnabled, lastSyncOk } = overseerrConfig(settings);
  if (filterEnabled && !reachable) return STALE_UNAVAILABLE;
  return lastSyncOk ? null : STALE_SYNC_FAILED;
}

/** A key left out or sent back masked is kept, an empty one is cleared, anything else replaces it. */
function applyKey(
  settings: ISettings,
  field: 'tmdbApiKey' | 'tautulliApiKey' | 'overseerrApiKey',
  key: string | undefined
) {
  if (key === undefined || key.includes(MASK)) return;
  settings[field] = key || undefined;
}

async function safeUrl(url: string): Promise<string> {
  const check = await assertSafeServiceUrl(url);
  if (!check.valid) {
    throw new DomainError('VALIDATION_FAILED', check.error || 'Invalid or disallowed service URL');
  }
  return check.normalized || url;
}

/**
 * Applies the integration part of an Admin's update to `settings` without saving, so a refusal
 * leaves everything stored as it was. A move to another Plex server writes users' tokens, so it is
 * not applied here: its URL is returned for the caller to run once nothing can be refused.
 */
export async function applyIntegrationUpdate(
  settings: ISettings,
  { plex, tmdb, overseerr, tautulli }: SettingsUpdateBody
): Promise<{ nextPlexServerUrl: string | null }> {
  let nextPlexServerUrl: string | null = null;
  if (plex?.serverUrl) {
    const url = await safeUrl(plex.serverUrl);
    if (url !== settings.plexServerUrl) nextPlexServerUrl = url;
  }

  applyKey(settings, 'tmdbApiKey', tmdb?.apiKey);

  if (overseerr) {
    if (overseerr.url !== undefined) {
      settings.overseerrUrl = overseerr.url ? await safeUrl(overseerr.url) : undefined;
    }
    applyKey(settings, 'overseerrApiKey', overseerr.apiKey);
    if (overseerr.filterEnabled !== undefined) {
      settings.overseerrFilterEnabled = !!overseerr.filterEnabled;
    }
  }

  if (tautulli) {
    if (tautulli.url !== undefined) {
      settings.tautulliUrl = tautulli.url ? await safeUrl(tautulli.url) : undefined;
    }
    applyKey(settings, 'tautulliApiKey', tautulli.apiKey);
    if (tautulli.enabled !== undefined) {
      settings.tautulliEnabled = !!tautulli.enabled;
    }
    if (tautulli.syncIntervalMinutes !== undefined) {
      settings.tautulliSyncIntervalMinutes = Math.max(5, Math.min(1440, tautulli.syncIntervalMinutes));
    }
    if (settings.tautulliEnabled) {
      const { url, apiKey } = tautulliConfig(settings);
      if (!url) throw new DomainError('VALIDATION_FAILED', 'Tautulli URL is required when sync is enabled');
      if (!apiKey) throw new DomainError('VALIDATION_FAILED', 'Tautulli API key is required when sync is enabled');
    }
  }

  return { nextPlexServerUrl };
}

/** The settings as the Admin's settings screens see them: integration keys only masked, never whole. */
export async function settingsResponseBody(settings: ISettings): Promise<Json<SettingsResponse>> {
  const tmdbKey = tmdbApiKey(settings);
  const tautulli = tautulliConfig(settings);
  const overseerr = overseerrConfig(settings);

  return {
    setupComplete: settings.setupComplete,
    credentialsNeedingReentry: await findCredentialsNeedingReentry(),
    plex: {
      serverUrl: settings.plexServerUrl || null,
      username: settings.plexUsername || null,
      machineId: settings.plexMachineId || null,
    },
    tmdb: {
      hasKey: !!tmdbKey,
      keyMasked: maskKey(tmdbKey),
    },
    tautulli: {
      url: tautulli.url,
      enabled: tautulli.enabled,
      hasKey: !!tautulli.apiKey,
      keyMasked: maskKey(tautulli.apiKey),
      syncIntervalMinutes: settings.tautulliSyncIntervalMinutes,
      lastSync: settings.tautulliLastSync || null,
    },
    overseerr: {
      url: overseerr.url,
      filterEnabled: overseerr.filterEnabled,
      hasKey: !!overseerr.apiKey,
      keyMasked: maskKey(overseerr.apiKey),
      lastSyncAt: overseerr.lastSyncAt,
      lastSyncOk: overseerr.lastSyncOk,
    },
    syncFrequencyHours: settings.syncFrequencyHours,
    uiPreferences: {
      theme: settings.uiPreferences?.theme ?? 'dark',
      defaultMediaType: settings.uiPreferences?.defaultMediaType ?? 'movie',
      tvSelectionMode: settings.uiPreferences?.tvSelectionMode ?? 'show',
      animationStyle: settings.uiPreferences?.animationStyle ?? 'slots',
      animationSpeed: settings.uiPreferences?.animationSpeed ?? 'normal',
    },
  };
}
