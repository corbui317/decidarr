// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';

const sqlite = new DatabaseSync(':memory:');

vi.mock('expo-sqlite', () => ({
  openDatabaseAsync: async () => ({
    execAsync: async (sql: string) => sqlite.exec(sql),
  }),
}));

const createTable = 'CREATE TABLE auth_session_metadata (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)';

/** A fresh copy of the module, so each case opens the database itself. */
async function openAndClear() {
  vi.resetModules();
  const { getDatabase, clearLocalData } = await import('../../../apps/mobile/src/db/database');
  await getDatabase();
  await clearLocalData();
}

describe('the mobile local database', () => {
  it('opens and clears on a new install', async () => {
    await expect(openAndClear()).resolves.toBeUndefined();
  });

  it('still opens and clears where an older version left its unused table', async () => {
    sqlite.exec(createTable);
    await expect(openAndClear()).resolves.toBeUndefined();
  });
});
