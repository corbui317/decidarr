import { test, expect, type Page } from '@playwright/test';
import { resetE2eDatabase, completeSetupWizard } from './helpers/e2e-test-helpers';

/** The demo library's two movies are from different years with scores a point apart. */
test.describe('One-ended filter ranges', () => {
  test.beforeEach(async ({ request }) => {
    await resetE2eDatabase(request);
  });

  async function openFiltersWithALibrary(page: Page) {
    await page.goto('/');
    await completeSetupWizard(page);
    await page.getByRole('button', { name: /Movies/ }).last().click();
    await page.getByRole('button', { name: /Filters/ }).click();
    await expect(page.getByText(/items match/i)).toBeVisible();
  }

  for (const [both, cleared] of [
    [['Year from', '1900', 'Year to', '2100'], 'Year from'],
    [['Year from', '1900', 'Year to', '2100'], 'Year to'],
    [['Minimum score', '0', 'Maximum score', '10'], 'Minimum score'],
    [['Minimum score', '0', 'Maximum score', '10'], 'Maximum score'],
  ] as const) {
    test(`clearing "${cleared}" keeps the Pool count and Spin working`, async ({ page }) => {
      test.setTimeout(90_000);
      await openFiltersWithALibrary(page);
      await page.getByLabel(both[0]).fill(both[1]);
      await page.getByLabel(both[2]).fill(both[3]);
      await expect(page.getByText(/items match/i)).toBeVisible();

      const reply = page.waitForResponse((res) => res.url().includes('/api/selection/pool-count'));
      await page.getByLabel(cleared).fill('');
      expect((await reply).status()).toBe(200);

      const spin = page.waitForResponse((res) => res.url().includes('/api/selection/random'));
      await page.getByRole('button', { name: /^Spin|SPIN/ }).first().click();
      expect((await spin).status()).toBe(200);
    });
  }
});
