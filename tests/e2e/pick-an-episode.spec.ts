import { test, expect } from '@playwright/test';
import { resetE2eDatabase, completeSetupWizard } from './helpers/e2e-test-helpers';

test('"Pick an Episode" names the episode in the result and in Recent Spins', async ({ page, request }) => {
  test.setTimeout(60000);
  await resetE2eDatabase(request);
  await page.goto('/');
  await completeSetupWizard(page);
  // Only the worst-case dataset has a TV library.
  const switched = await page.evaluate(async () => {
    const res = await fetch('/api/test/dataset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataset: 'worst' }),
    });
    return res.status;
  });
  expect(switched).toBe(200);
  await page.reload();

  // Saved in Settings and used by the very next Spin, with no reload.
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('TV Selection Mode').selectOption({ label: 'Pick an Episode' });
  await page.getByRole('button', { name: 'Save Preferences' }).click();
  await expect(page.getByText('Preferences saved successfully')).toBeVisible();
  await page.getByRole('button', { name: 'Close settings' }).click();
  await page.getByRole('button', { name: 'TV Shows', exact: true }).click();

  const library = page.getByRole('group', { name: 'TV Shows' }).getByRole('button').first();
  if ((await library.getAttribute('aria-pressed')) !== 'true') await library.click();
  const spin = page.getByRole('button', { name: 'Spin for a random pick' });
  await expect(spin).toBeEnabled({ timeout: 15000 });

  await spin.click();
  await page.getByRole('button', { name: 'Skip (Esc)' }).click();

  await expect(page.getByText(/^Season 1, Episode [123]: Fake Episode [123]$/)).toBeVisible();
  await expect(page.getByText(/^S1 E[123] · /).first()).toBeVisible();
});
