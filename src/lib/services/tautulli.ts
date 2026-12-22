import { createLogger } from '../logger';
import { createIntegrationClient, type IntegrationClient } from '../integrations/client';

const logger = createLogger('TautulliService');
const TAUTULLI_TIMEOUT_MS = 10_000;

export interface TautulliUser {
  user_id: number;
  username: string;
  friendly_name: string;
  thumb: string;
}

export interface TautulliHistoryItem {
  reference_id: number;
  rating_key: string;
  parent_rating_key?: string;
  grandparent_rating_key?: string;
  title: string;
  grandparent_title?: string;
  year: number;
  media_type: 'movie' | 'episode';
  watched_status: number;
  stopped: number;
  user_id: number;
  user: string;
}

export class TautulliService {
  private client: IntegrationClient;

  constructor(baseUrl: string, apiKey: string) {
    this.client = createIntegrationClient({
      integration: 'Tautulli',
      baseUrl,
      auth: { query: 'apikey', value: apiKey },
      timeoutMs: TAUTULLI_TIMEOUT_MS,
    });
  }

  private command(cmd: string, params: Record<string, string | number> = {}): Promise<Response> {
    return this.client.request('/api/v2', { query: { cmd, ...params } });
  }

  async testConnection(): Promise<{ success: boolean; error?: string }> {
    try {
      const response = await this.command('get_tautulli_info');
      if (!response.ok) {
        return { success: false, error: `HTTP ${response.status}` };
      }
      const data = await response.json();
      if (data.response?.result !== 'success') {
        return { success: false, error: data.response?.message || 'Unknown error' };
      }
      logger.info('Connection test successful', { version: data.response?.data?.tautulli_version });
      return { success: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      logger.error('Connection test failed', { error: message });
      return { success: false, error: message };
    }
  }

  /** Throws when Tautulli cannot say who its users are: an empty list would read as "nobody". */
  async getUsers(): Promise<TautulliUser[]> {
    const rows = await this.data('get_users');
    return (rows as Record<string, unknown>[]).map((u) => ({
      user_id: u.user_id as number,
      username: u.username as string,
      friendly_name: u.friendly_name as string,
      thumb: u.thumb as string,
    }));
  }

  /** Every finished play of `userId`, all pages. */
  async getWatchHistoryPaged(
    userId: number,
    mediaType: 'movie' | 'episode',
    pageSize: number = 500
  ): Promise<TautulliHistoryItem[]> {
    const all: TautulliHistoryItem[] = [];

    for (let start = 0; ; start += pageSize) {
      const data = (await this.data('get_history', {
        user_id: userId,
        media_type: mediaType,
        length: pageSize,
        start,
      })) as { data?: Record<string, unknown>[] };
      const page = data.data ?? [];
      all.push(
        ...page
          .filter((h) => h.watched_status === 1)
          .map((h) => ({
            reference_id: h.reference_id as number,
            rating_key: String(h.rating_key),
            parent_rating_key: h.parent_rating_key ? String(h.parent_rating_key) : undefined,
            grandparent_rating_key: h.grandparent_rating_key ? String(h.grandparent_rating_key) : undefined,
            title: h.title as string,
            grandparent_title: h.grandparent_title as string | undefined,
            year: h.year as number,
            media_type: h.media_type as 'movie' | 'episode',
            watched_status: h.watched_status as number,
            stopped: h.stopped as number,
            user_id: h.user_id as number,
            user: h.user as string,
          }))
      );
      // Judged on what Tautulli returned: unfinished plays still fill a page.
      if (page.length < pageSize) return all;
    }
  }

  /** The `data` of a command Tautulli reports as successful. */
  private async data(cmd: string, params: Record<string, string | number> = {}): Promise<unknown> {
    const response = await this.command(cmd, params);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = await response.json();
    if (body.response?.result !== 'success') {
      throw new Error(body.response?.message || `${cmd} failed`);
    }
    return body.response.data ?? [];
  }
}
