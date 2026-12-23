import { test, expect } from '@playwright/test';
import { resetE2eDatabase, completeSetupWizard } from './helpers/e2e-test-helpers';

test.describe('Setup flow', () => {
  test.beforeEach(async ({ request }) => {
    await resetE2eDatabase(request);
  });

  test('shows setup wizard on fresh install', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Welcome to Decidarr')).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: /Get Started/i })).toBeVisible();
  });

  test('completes setup wizard and reaches dashboard', async ({ page }) => {
    test.setTimeout(60000);
    await page.goto('/');
    await completeSetupWizard(page);
    await expect(page.getByText(/DECIDARR|SPIN/i).first()).toBeVisible({ timeout: 15000 });
  });

  test('spinning again right away, while the last machine is still fading out, reaches a result', async ({ page }) => {
    test.setTimeout(60000);
    await page.goto('/');
    await completeSetupWizard(page);
    await page.getByRole('group', { name: 'Movies' }).getByRole('button', { name: 'Movies', exact: true }).click();
    for (let spin = 0; spin < 3; spin++) {
      await page.getByRole('button', { name: 'Spin for a random pick' }).click({ timeout: 10000 });
      await page.getByRole('button', { name: 'Skip (Esc)' }).click();
      await page.getByRole('button', { name: 'Back to Machine' }).click({ timeout: 10000 });
    }
  });
});
