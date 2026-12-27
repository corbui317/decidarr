import { test, expect } from '@playwright/test';
import { resetE2eDatabase, completeSetupWizard } from './helpers/e2e-test-helpers';

test.describe('Plinko', () => {
  test.beforeEach(async ({ request }) => {
    await resetE2eDatabase(request);
  });

  test('the ball lands in the slot showing the picked title, highlighted, before the result shows', async ({ page }) => {
    test.setTimeout(60000);
    await page.goto('/');
    await completeSetupWizard(page);
    const saved = await page.evaluate(async () => {
      const res = await fetch('/api/users/me/preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ animationStyle: 'plinko' }),
      });
      return res.status;
    });
    expect(saved).toBe(200);
    await page.reload();

    const movies = page.getByRole('group', { name: 'Movies' }).getByRole('button', { name: /Movies/ });
    if ((await movies.getAttribute('aria-pressed')) !== 'true') await movies.click();
    const spin = page.getByRole('button', { name: 'Spin for a random pick' });
    await expect(spin).toBeEnabled({ timeout: 15000 });

    // Watch from inside the page, so no polling window can miss the landed board.
    await page.evaluate(() => {
      const seen: Record<string, unknown> = {};
      Object.assign(window, { seen });
      const resultShown = () => document.body.textContent!.includes('Spin Again');
      // A landed slot shows a poster named by its alt text, or the title itself where there is none.
      const nameOf = (slot: Element) => slot.querySelector('img')?.alt || slot.textContent || '';
      const readBoard = () => {
        const highlighted = document.querySelector<HTMLElement>('[data-testid="plinko-slot"].ring-2');
        // The fading-out board stays in the DOM beside the result; only readings before it count.
        if (!highlighted || resultShown()) return;
        const ball = document.querySelector<HTMLElement>('[data-testid="plinko-ball"]')!;
        const { left, width } = ball.getBoundingClientRect();
        const box = highlighted.getBoundingClientRect();
        const slots = [...document.querySelectorAll('[data-testid="plinko-slot"]')];
        seen.board = {
          depth: parseFloat(ball.style.top),
          ballOverHighlight: left + width / 2 >= box.left && left + width / 2 <= box.right,
          highlighted: nameOf(highlighted),
          titles: slots.map((slot) => nameOf(slot)),
        };
      };
      new MutationObserver(() => {
        if (seen.landedAt === undefined && document.querySelector('[data-testid="plinko-slot"].ring-2')) {
          seen.landedAt = performance.now();
        }
        // Re-read on every change while the board is up: the last reading has the ball where it came to rest.
        // Waiting for frames instead can outlast the landing hold on a slow machine.
        readBoard();
        if (seen.resultAt === undefined && resultShown()) seen.resultAt = performance.now();
      }).observe(document.body, { subtree: true, childList: true, attributes: true });
    });

    const reply = page.waitForResponse((res) => res.url().endsWith('/api/selection/random'));
    await spin.click();
    const { selection, otherTitles } = await (await reply).json();

    await expect(page.getByRole('button', { name: 'Spin Again' })).toBeVisible({ timeout: 15000 });
    const { board, landedAt, resultAt } = await page.evaluate(
      () =>
        (
          window as unknown as {
            seen: {
              board: {
                depth: number;
                ballOverHighlight: boolean;
                highlighted: string;
                titles: string[];
              };
              landedAt: number;
              resultAt: number;
            };
          }
        ).seen
    );

    const { depth, ballOverHighlight, highlighted, titles } = board;
    // Longer than the screen's fade alone, which is all there was without the pause. A slow machine only widens it.
    expect(resultAt - landedAt).toBeGreaterThan(600);
    // The ball rests at 92% of the board's height.
    expect(depth).toBeGreaterThan(90);
    expect(ballOverHighlight).toBe(true);
    expect(highlighted).toBe(selection.title);
    expect(titles.filter(Boolean).sort()).toEqual(
      [selection.title, ...otherTitles.map((other: { title: string }) => other.title)].sort()
    );
    expect(otherTitles.length).toBeGreaterThan(0);
  });
});
