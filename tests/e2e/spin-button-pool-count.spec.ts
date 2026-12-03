import { test, expect } from '@playwright/test';
import { resetE2eDatabase, completeSetupWizard } from './helpers/e2e-test-helpers';

// A Spin button that is enabled and then disabled again swallows a press that lands on the change.
test('after picking a library the Spin button enables once, when the Pool is counted', async ({ page, request }) => {
  test.setTimeout(60000);
  await resetE2eDatabase(request);
  await page.goto('/');
  await completeSetupWizard(page);

  const spin = page.getByRole('button', { name: 'Spin for a random pick' });
  const movies = page.getByRole('group', { name: 'Movies' }).getByRole('button', { name: /Movies/ });
  await expect(movies).toHaveAttribute('aria-pressed', 'false');
  await expect(spin).toBeDisabled();
  await spin.evaluate((button: HTMLButtonElement) => {
    const states: boolean[] = [];
    (window as unknown as { spinEnabled: boolean[] }).spinEnabled = states;
    new MutationObserver(() => states.push(!button.disabled)).observe(button, { attributeFilter: ['disabled'] });
  });

  await movies.click();
  await expect(page.getByText('items in pool')).toBeVisible({ timeout: 15000 });
  await expect(spin).toBeEnabled();

  expect(await page.evaluate(() => (window as unknown as { spinEnabled: boolean[] }).spinEnabled)).toEqual([true]);
});
