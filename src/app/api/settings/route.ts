import { route } from '@/lib/request/route';
import { invalidateAccessibleLibraryCache } from '@/lib/auth';
import { createLogger } from '@/lib/logger';
import { getOrCreateSettings } from '@/lib/models/Settings';
import { applyIntegrationUpdate, settingsResponseBody } from '@/lib/integration-settings';
import { setPlexServer } from '@/lib/plex-server-access';
import {
  APP_THEMES,
  ANIMATION_STYLES,
  ANIMATION_SPEEDS,
  settingsResponseSchema,
  settingsUpdateBodySchema,
  settingsUpdateResponseSchema,
} from '@decidarr/api-contracts';

// Reads the session and database on every request; never prerender at build time.
export const dynamic = 'force-dynamic';

const logger = createLogger('API:Settings');

export const GET = route({ access: 'admin', response: settingsResponseSchema }, async ({ reply }) => {
  logger.debug('Fetching settings');
  const settings = await getOrCreateSettings();
  logger.debug('Settings fetched successfully');
  return reply(await settingsResponseBody(settings));
});

export const PUT = route(
  { access: 'admin', body: settingsUpdateBodySchema, response: settingsUpdateResponseSchema },
  async ({ body, session, reply }) => {
    const settings = await getOrCreateSettings();
    const { nextPlexServerUrl } = await applyIntegrationUpdate(settings, body);

    if (body.syncFrequencyHours !== undefined) {
      settings.syncFrequencyHours = Math.max(1, Math.min(168, body.syncFrequencyHours));
    }

    if (body.uiPreferences) {
      if (body.uiPreferences.theme && APP_THEMES.includes(body.uiPreferences.theme as (typeof APP_THEMES)[number])) {
        settings.uiPreferences.theme = body.uiPreferences.theme as (typeof APP_THEMES)[number];
      }
      if (body.uiPreferences.defaultMediaType) {
        settings.uiPreferences.defaultMediaType = body.uiPreferences.defaultMediaType as typeof settings.uiPreferences.defaultMediaType;
      }
      if (body.uiPreferences.tvSelectionMode) {
        settings.uiPreferences.tvSelectionMode = body.uiPreferences.tvSelectionMode as typeof settings.uiPreferences.tvSelectionMode;
      }
      if (
        body.uiPreferences.animationStyle &&
        ANIMATION_STYLES.includes(body.uiPreferences.animationStyle as (typeof ANIMATION_STYLES)[number])
      ) {
        settings.uiPreferences.animationStyle = body.uiPreferences.animationStyle as (typeof ANIMATION_STYLES)[number];
      }
      if (
        body.uiPreferences.animationSpeed &&
        ANIMATION_SPEEDS.includes(body.uiPreferences.animationSpeed as (typeof ANIMATION_SPEEDS)[number])
      ) {
        settings.uiPreferences.animationSpeed = body.uiPreferences.animationSpeed as (typeof ANIMATION_SPEEDS)[number];
      }
    }

    if (nextPlexServerUrl) {
      await setPlexServer(settings, nextPlexServerUrl, session.userId);
    }
    await settings.save();

    if (nextPlexServerUrl) {
      invalidateAccessibleLibraryCache();
    }

    return reply({ success: true, settings: await settingsResponseBody(settings) });
  }
);
