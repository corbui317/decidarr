import { describe, it, expect, beforeEach, vi } from 'vitest';
import { clearDatabase } from '../../helpers/mongo';
import { seedConfiguredSettings, seedTestUser } from '../../helpers/auth';
import { connectDB } from '@/lib/db';
import { User } from '@/lib/models/User';
import { isRealPlexUserId } from '@/lib/plex-user-id';
import { bindUpgradedAdmin } from '@/lib/upgraded-admin';

describe('the upgraded Admin', () => {
  beforeEach(async () => {
    await connectDB();
    await clearDatabase();
    await seedConfiguredSettings();
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  it('counts only digits as a real Plex user id', () => {
    expect(isRealPlexUserId('1000042')).toBe(true);
    expect(['', 'migrated-solo', 'legacy-solo', 'solo', 'solo42', '-1', '1.5'].filter(isRealPlexUserId)).toEqual([]);
  });

  it.each(['migrated-solo', 'legacy-solo', 'solo'])('binds the stand-in %s to the Plex account', async (standIn) => {
    const admin = await seedTestUser({ plexUserId: standIn });

    expect(await bindUpgradedAdmin(admin, '42')).toBe(true);
    expect((await User.findById(admin._id))?.plexUserId).toBe('42');
  });

  it('leaves an Admin who already has a real id alone', async () => {
    const admin = await seedTestUser({ plexUserId: '7' });

    expect(await bindUpgradedAdmin(admin, '42')).toBe(false);
    expect((await User.findById(admin._id))?.plexUserId).toBe('7');
  });

  it('does not bind an id another User already holds', async () => {
    const admin = await seedTestUser({ plexUserId: 'migrated-solo' });
    await seedTestUser({ plexUserId: '42', plexUsername: 'friend', isAdmin: false });

    expect(await bindUpgradedAdmin(admin, '42')).toBe(false);
    expect((await User.findById(admin._id))?.plexUserId).toBe('migrated-solo');
  });
});
