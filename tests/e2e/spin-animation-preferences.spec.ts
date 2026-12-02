import { test, expect, type Page } from '@playwright/test';
import { resetE2eDatabase, completeSetupWizard } from './helpers/e2e-test-helpers';

const animation = (page: Page) => page.locator('[data-animation]');
const spinButton = (page: Page) => page.getByRole('button', { name: 'Spin for a random pick' });

async function selectMovies(page: Page) {
  const movies = page.getByRole('group', { name: 'Movies' }).getByRole('button', { name: /Movies/ });
  if ((await movies.getAttribute('aria-pressed')) !== 'true') await movies.click();
  await expect(spinButton(page)).toBeEnabled({ timeout: 15000 });
}

async function chooseInSettings(page: Page, choice: { style?: string; speed?: string }) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  if (choice.style) await page.getByLabel('Spin Animation').selectOption({ label: choice.style });
  if (choice.speed) await page.getByLabel('Animation Speed').selectOption({ label: choice.speed });
}

const closeSettings = (page: Page) => page.getByRole('button', { name: 'Close settings' }).click();

async function save(page: Page, choice: { style?: string; speed?: string }) {
  await chooseInSettings(page, choice);
  await page.getByRole('button', { name: 'Save Preferences' }).click();
  await expect(page.getByText('Preferences saved successfully')).toBeVisible();
  await closeSettings(page);
}

test.describe('Saved spin animation preferences', () => {
  test.beforeEach(async ({ page, request }) => {
    test.setTimeout(90000);
    await resetE2eDatabase(request);
    await page.goto('/');
    await completeSetupWizard(page);
    await selectMovies(page);
  });

  test('the next Spin after saving Roulette Wheel plays it without a reload', async ({ page }) => {
    await save(page, { style: 'Roulette Wheel' });
    await spinButton(page).click();
    await expect(animation(page)).toHaveAttribute('data-animation', 'roulette');
  });
});
