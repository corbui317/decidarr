import { describe, it, expect, vi, beforeEach } from 'vitest';
import { clearDatabase } from '../../helpers/mongo';
import { seedConfiguredSettings } from '../../helpers/auth';

describe('runMigrations', () => {
  beforeEach(async () => {
    await clearDatabase();
    vi.resetModules();
  });

  it('retries on next call when a prior invocation threw before completion', async () => {
    await seedConfiguredSettings();

    const upgradeMock = vi.fn()
      .mockRejectedValueOnce(new Error('transient db error'))
      .mockResolvedValueOnce(undefined);
    const mockStorage = () =>
      vi.doMock('@/lib/library/chunked-storage', async (importOriginal) => ({
        ...(await importOriginal<typeof import('@/lib/library/chunked-storage')>()),
        upgradeLibraryStorage: upgradeMock,
      }));

    mockStorage();
    const { runMigrations, resetMigrationStateForTests } = await import('@/lib/migrate');
    resetMigrationStateForTests();

    await expect(runMigrations()).rejects.toThrow('transient db error');

    vi.resetModules();
    mockStorage();

    const { runMigrations: runMigrationsAgain, resetMigrationStateForTests: resetAgain } =
      await import('@/lib/migrate');
    resetAgain();

    await expect(runMigrationsAgain()).resolves.toBeUndefined();
    expect(upgradeMock).toHaveBeenCalledTimes(2);
  });
});
