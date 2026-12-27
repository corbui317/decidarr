import { test, expect, type Page } from '@playwright/test';
import { resetE2eDatabase, completeSetupWizard } from './helpers/e2e-test-helpers';

const animation = (page: Page) => page.locator('[data-animation]');
const spinButton = (page: Page) => page.getByRole('button', { name: 'Spin for a random pick' });

async function selectMovies(page: Page) {
  const movies = page.getByRole('group', { name: 'Movies' }).getByRole('button', { name: 'Movies', exact: true });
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

const backToMachine = (page: Page) => page.getByRole('button', { name: 'Back to Machine' }).click();

/** Spins, checks which animation renders, then skips it and returns to the machine. */
async function expectSpinToPlay(page: Page, style: string) {
  await spinButton(page).click();
  await expect(animation(page)).toHaveAttribute('data-animation', style);
  await page.getByRole('button', { name: 'Skip (Esc)' }).click();
  await backToMachine(page);
  // The machine fades out; the next spin's check must not see this one.
  await expect(animation(page)).toHaveCount(0);
}

/** Spins and returns how long the Plinko animation stayed on screen, timed in the browser. */
async function timePlinkoSpin(page: Page) {
  const duration = page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let start: number | null = null;
        const observer = new MutationObserver(() => {
          const playing = document.querySelector('[data-animation="plinko"]') !== null;
          if (playing && start === null) start = performance.now();
          if (!playing && start !== null) {
            observer.disconnect();
            resolve(performance.now() - start);
          }
        });
        observer.observe(document.body, { childList: true, subtree: true });
      })
  );
  await spinButton(page).click();
  // Fails in seconds, readably, if another animation (or none) plays.
  await expect(animation(page)).toHaveAttribute('data-animation', 'plinko');
  const ms = await duration;
  await backToMachine(page);
  return ms;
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

  test('every saved style renders on the next Spin, including Plinko back to Slots', async ({ page }) => {
    for (const [label, style] of [
      ['Roulette Wheel', 'roulette'],
      ['Wheel of Fortune', 'wheel'],
      ['Plinko', 'plinko'],
      ['Slots', 'slots'],
    ]) {
      await save(page, { style: label });
      await expectSpinToPlay(page, style);
    }
  });

  test('a saved speed changes how long the next Plinko Spin runs', async ({ page }) => {
    await save(page, { style: 'Plinko', speed: 'Normal' });
    const normal = await timePlinkoSpin(page);
    await save(page, { speed: 'Dramatic' });
    const dramatic = await timePlinkoSpin(page);
    await save(page, { speed: 'Fast' });
    const fast = await timePlinkoSpin(page);

    // Nominal 2.1s / 3.2s / 1.8s: only the stop on each peg changes, not gravity. The margins absorb a slow runner.
    expect(dramatic).toBeGreaterThan(normal + 700);
    expect(fast).toBeLessThan(normal - 100);
  });

  test('saved Random resolves a style on each Spin', async ({ page }) => {
    await save(page, { style: 'Random' });
    for (const [roll, style] of [
      [0.3, 'roulette'],
      [0.6, 'wheel'],
    ] as const) {
      await page.evaluate((value) => {
        Math.random = () => value;
      }, roll);
      await expectSpinToPlay(page, style);
    }
  });

  test('a saved default media type changes the dashboard at once', async ({ page }) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByLabel('Default Media Type').selectOption('show');
    await page.getByRole('button', { name: 'Save Preferences' }).click();
    await expect(page.getByText('Preferences saved successfully')).toBeVisible();
    await closeSettings(page);
    await expect(page.getByRole('group', { name: 'Movies' })).toBeHidden();
    await expect(spinButton(page)).toBeDisabled();
  });

  test('the saved theme is on the page before the app has loaded', async ({ page }) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /Vegas Casino/ }).click();
    await page.getByRole('button', { name: 'Save Preferences' }).click();
    await expect(page.getByText('Preferences saved successfully')).toBeVisible();
    // Without the app's scripts, only the inline one can apply it.
    await page.route('**/_next/**/*.js*', (route) => route.abort());
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'vegas');
  });

  test('closing Settings without saving keeps the saved style', async ({ page }) => {
    await save(page, { style: 'Wheel of Fortune' });
    await chooseInSettings(page, { style: 'Roulette Wheel' });
    await closeSettings(page);
    await expectSpinToPlay(page, 'wheel');
  });

  test('a failed save shows the error and keeps the saved style', async ({ page }) => {
    await save(page, { style: 'Wheel of Fortune' });
    await page.route('**/api/users/me/preferences', (route) =>
      route.request().method() === 'PUT'
        ? route.fulfill({ status: 500, json: { error: 'Preferences store is down', code: 'INTERNAL' } })
        : route.continue()
    );
    await chooseInSettings(page, { style: 'Roulette Wheel' });
    await page.getByRole('button', { name: 'Save Preferences' }).click();
    await expect(page.getByText('Preferences store is down')).toBeVisible();
    await closeSettings(page);
    await expectSpinToPlay(page, 'wheel');
  });

  // The delayed variant holds back the preferences the reloaded dashboard applies.
  for (const delayMs of [0, 4000]) {
    test(`the saved style and speed still apply after a reload (preferences delayed ${delayMs}ms)`, async ({ page }) => {
      await save(page, { style: 'Plinko', speed: 'Normal' });
      const normal = await timePlinkoSpin(page);
      await save(page, { speed: 'Dramatic' });
      await page.route('**/api/auth/me', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        await route.continue();
      });
      await page.reload();
      // Nothing on screen shows that the preferences arrived; an idle network means every
      // /api/auth/me reply, is in.
      await page.waitForLoadState('networkidle');
      await selectMovies(page);

      expect(await timePlinkoSpin(page)).toBeGreaterThan(normal + 700);
    });
  }

  for (const style of ['Slots', 'Roulette Wheel', 'Wheel of Fortune', 'Plinko']) {
    test(`${style}: nothing on the page shows the pick while the machine runs`, async ({ page }) => {
      await save(page, { style });
      // Every change of the page while a machine runs and before it lands (the hold shows the title).
      await page.evaluate(() => {
        const frames: string[] = [];
        Object.assign(window, { frames });
        let start: number | undefined;
        const read = () => {
          if (!document.querySelector('[data-animation]')) return;
          start ??= performance.now();
          if (performance.now() - start < 1000) frames.push(document.body.innerText);
        };
        new MutationObserver(read).observe(document.body, { subtree: true, childList: true, attributes: true });
      });
      const reply = page.waitForResponse((res) => res.url().endsWith('/api/selection/random'));
      await spinButton(page).click();
      const { selection } = await (await reply).json();
      await expect(page.getByRole('button', { name: 'Spin Again' })).toBeVisible({ timeout: 20000 });

      const frames = await page.evaluate(() => (window as unknown as { frames: string[] }).frames);
      expect(frames.length).toBeGreaterThan(0);
      expect(frames.filter((text) => text.includes(selection.title))).toEqual([]);
      // Once revealed, the spin is in Recent Spins.
      await expect(page.getByRole('button', { name: `Remove ${selection.title} from history` })).toBeVisible();
    });
  }
});
