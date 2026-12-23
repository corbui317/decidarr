import { test, expect } from '@playwright/test';
import { resetE2eDatabase, completeSetupWizard } from './helpers/e2e-test-helpers';

// The app server runs with DECIDARR_SETUP_SECRET set (playwright.config.ts), like a real install.
test.describe('Setup key', () => {
  test.beforeEach(async ({ request }) => {
    await resetE2eDatabase(request);
  });

  test('the right setup key gets through Plex sign-in to the dashboard', async ({ page }) => {
    test.setTimeout(60000);
    await page.goto('/');
    await completeSetupWizard(page);
    await expect(page.getByText(/DECIDARR|SPIN/i).first()).toBeVisible({ timeout: 15000 });
  });

  test('an empty setup key says it is needed and where to find it', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Get Started/i }).click();
    await page.getByRole('button', { name: /Sign in with Plex/i }).click();
    await expect(page.getByText(/Enter the setup key/i)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'TMDB Integration' })).toHaveCount(0);
  });

  test('a wrong setup key says it is wrong', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Get Started/i }).click();
    await page.getByLabel('Setup key').fill('not-the-setup-key-at-all');
    await page.getByRole('button', { name: /Sign in with Plex/i }).click();
    await expect(page.getByText(/setup key is incorrect/i)).toBeVisible({ timeout: 15000 });
  });

  test('a key cleared after a wrong try is not sent again', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Get Started/i }).click();
    const key = page.getByLabel('Setup key');
    await key.fill('not-the-setup-key-at-all');
    await page.getByRole('button', { name: /Sign in with Plex/i }).click();
    await expect(page.getByText(/setup key is incorrect/i)).toBeVisible({ timeout: 15000 });
    await key.fill('');
    await page.getByRole('button', { name: /Sign in with Plex/i }).click();
    await expect(page.getByText(/Enter the setup key/i)).toBeVisible();
  });
});
