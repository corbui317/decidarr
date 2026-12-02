import { test, expect } from '@playwright/test';
import { resetE2eDatabase, completeSetupWizard } from './helpers/e2e-test-helpers';

test.describe('Plinko', () => {
  test.beforeEach(async ({ request }) => {
    await resetE2eDatabase(request);
  });

  test('the ball lands in the slot showing the picked title, then the result shows', async ({ page }) => {
    test.setTimeout(60000);
    await page.goto('/');
    await completeSetupWizard(page);
    const saved = await page.evaluate(async () => {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uiPreferences: { animationStyle: 'plinko' } }),
      });
      return res.status;
    });
    expect(saved).toBe(200);
    await page.reload();

    const movies = page.getByRole('group', { name: 'Movies' }).getByRole('button', { name: /Movies/ });
    if ((await movies.getAttribute('aria-pressed')) !== 'true') await movies.click();
    const spin = page.getByRole('button', { name: 'Spin for a random pick' });
    await expect(spin).toBeEnabled({ timeout: 15000 });

    // The result screen replaces the board as the ball lands, so keep what each painted frame showed of it.
    await page.evaluate(() => {
      const sample = () => {
        const ball = document.querySelector<HTMLElement>('[data-testid="plinko-ball"]');
        if (ball) {
          const { left, width } = ball.getBoundingClientRect();
          const centre = left + width / 2;
          const slots = [...document.querySelectorAll<HTMLElement>('[data-testid="plinko-slot"]')];
          const under = slots.find((slot) => {
            const box = slot.getBoundingClientRect();
            return centre >= box.left && centre <= box.right;
          });
          Object.assign(window, {
            lastBoard: {
              depth: parseFloat(ball.style.top),
              landedOn: under?.textContent,
              titles: slots.map((slot) => slot.textContent ?? ''),
            },
          });
        }
        requestAnimationFrame(sample);
      };
      sample();
    });

    const reply = page.waitForResponse((res) => res.url().endsWith('/api/selection/random'));
    await spin.click();
    const { selection, otherTitles } = await (await reply).json();

    await expect(page.getByRole('button', { name: 'Spin Again' })).toBeVisible({ timeout: 15000 });
    const { depth, landedOn, titles } = await page.evaluate(
      () => (window as unknown as { lastBoard: { depth: number; landedOn: string; titles: string[] } }).lastBoard
    );

    // The ball rests at 92% of the board's height.
    expect(depth).toBeGreaterThan(90);
    expect(landedOn).toBe(selection.title);
    expect(titles.filter(Boolean).sort()).toEqual(
      [selection.title, ...otherTitles.map((other: { title: string }) => other.title)].sort()
    );
    expect(otherTitles.length).toBeGreaterThan(0);
  });
});
