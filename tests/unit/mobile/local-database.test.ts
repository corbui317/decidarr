// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';

const sqlite = new DatabaseSync(':memory:');

vi.mock('expo-sqlite', () => ({
  openDatabaseAsync: async () => ({
    execAsync: async (sql: string) => sqlite.exec(sql),
  }),
}));

import { clearLocalData, getDatabase } from '../../../apps/mobile/src/db/database';

const createTable = 'CREATE TABLE auth_session_metadata (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)';

describe('the mobile local database', () => {
  it('opens and clears on a new install', async () => {
    await getDatabase();
    await expect(clearLocalData()).resolves.toBeUndefined();
  });

  it('still opens and clears where an older version left its unused table', async () => {
    sqlite.exec(createTable);
    await expect(clearLocalData()).resolves.toBeUndefined();
  });
});
