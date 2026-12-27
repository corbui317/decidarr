import { test, expect, devices } from '@playwright/test';
import { resetE2eDatabase, completeSetupWizard } from './helpers/e2e-test-helpers';

const MOBILE_VIEWPORTS = [
  { name: '375px', width: 375, height: 667 },
  { name: '414px', width: 414, height: 896 },
] as const;

async function assertNoHorizontalOverflow(page: import('@playwright/test').Page) {
  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
  );
  expect(hasOverflow, 'page should not scroll horizontally').toBe(false);
}

async function assertMinTouchTarget(
  page: import('@playwright/test').Page,
  selector: string,
  label: string
) {
  const box = await page.locator(selector).first().boundingBox();
  expect(box, `${label} should be visible`).not.toBeNull();
  expect(box!.height, `${label} height`).toBeGreaterThanOrEqual(44);
  expect(box!.width, `${label} width`).toBeGreaterThanOrEqual(44);
}

for (const viewport of MOBILE_VIEWPORTS) {
  test.describe(`Mobile viewport smoke (${viewport.name})`, () => {
    test.beforeEach(async ({ page, request }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await resetE2eDatabase(request);
      await page.goto('/');
      await completeSetupWizard(page);
    });

    test('dashboard fits without horizontal overflow', async ({ page }) => {
      await expect(page.getByRole('button', { name: 'Spin for a random pick' })).toBeVisible({ timeout: 15000 });
      await assertNoHorizontalOverflow(page);
    });

    test('primary touch targets meet 44px minimum', async ({ page }) => {
      await expect(page.getByRole('button', { name: 'Spin for a random pick' })).toBeVisible({ timeout: 15000 });
      await assertMinTouchTarget(page, 'button[aria-label="Settings"]', 'Settings button');
      await assertMinTouchTarget(page, 'button[aria-label="Recent spins"]', 'Recent spins button');
      await assertMinTouchTarget(page, 'button[aria-label="Spin for a random pick"]', 'Spin button');
    });

    test('SPIN stays in the thumb zone and setup steps aside for the pick', async ({ page }) => {
      test.setTimeout(60000);
      const spin = page.getByRole('button', { name: 'Spin for a random pick' });
      // Nothing chosen yet: the dashboard is the machine and one line, and SPIN opens the libraries.
      await expect(page.getByRole('button', { name: /Choose a library/ })).toBeVisible({ timeout: 15000 });
      await expect(page.getByRole('group', { name: 'Movies' })).toBeHidden();
      await spin.click();
      const setup = page.getByRole('dialog', { name: 'Setup' });
      await expect(setup).toBeVisible();
      const movies = setup.getByRole('group', { name: 'Movies' }).getByRole('button', { name: 'Movies', exact: true });
      await movies.click();
      await setup.getByRole('button', { name: /Filters/ }).click();
      await assertNoHorizontalOverflow(page);
      await setup.getByRole('button', { name: 'Done' }).click();
      await expect(setup).toBeHidden();

      await expect(spin).toBeEnabled({ timeout: 15000 });
      await expect(page.getByRole('button', { name: /Movies · .* titles?/ })).toBeVisible();
      await expect(spin).toBeInViewport({ ratio: 1 });
      await spin.click();

      // The machine has the whole screen: no header, only a quiet Skip.
      await expect(page.getByRole('banner')).toBeHidden();
      await expect(page.getByRole('button', { name: 'Skip', exact: true })).toBeVisible();
      await assertNoHorizontalOverflow(page);

      await expect(page.getByText('Your fate has been decided!')).toBeInViewport({ timeout: 20000 });
      await expect(page.getByRole('button', { name: 'Spin Again' })).toBeInViewport({ ratio: 1 });
      await assertNoHorizontalOverflow(page);
      await page.getByRole('button', { name: 'Choose playback device' }).click();
      const desktopApp = page.getByRole('button', { name: /Desktop App/ });
      await expect(desktopApp).toBeVisible();
      const box = (await desktopApp.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Back to Machine' }).click();
      await expect(page.getByRole('button', { name: /Movies · .* titles?/ })).toBeVisible();
    });

    test('the last libraries come back on the next visit, and Recent Spins waits behind its icon', async ({ page }) => {
      test.setTimeout(60000);
      await page.getByRole('button', { name: 'Spin for a random pick' }).click();
      const setup = page.getByRole('dialog', { name: 'Setup' });
      await setup.getByRole('group', { name: 'Movies' }).getByRole('button', { name: 'Movies', exact: true }).click();
      await setup.getByRole('button', { name: 'Done' }).click();
      await page.reload();
      await expect(page.getByRole('button', { name: /Movies · .* titles?/ })).toBeVisible({ timeout: 15000 });

      await expect(page.getByRole('heading', { name: 'Recent Spins' })).toBeHidden();
      await page.getByRole('button', { name: 'Recent spins' }).click();
      await expect(page.getByRole('dialog', { name: 'Recent Spins' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();
    });

    test('settings modal opens and fits viewport', async ({ page }) => {
      await page.getByRole('button', { name: 'Settings' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      // Measure after the entrance scale has settled, not mid-animation.
      await expect(page.getByRole('dialog')).toHaveCSS('transform', 'none');
      await assertNoHorizontalOverflow(page);
      await assertMinTouchTarget(page, 'button[aria-label="Close settings"]', 'Close settings');
    });
  });
}

test.describe('PWA shell', () => {
  test('manifest and service worker are available', async ({ page }) => {
    const manifestResponse = await page.request.get('/manifest.webmanifest');
    expect(manifestResponse.ok()).toBe(true);
    const manifest = await manifestResponse.json();
    expect(manifest.display).toBe('standalone');
    expect(manifest.short_name).toBe('Decidarr');

    await page.goto('/');
    const swRegistered = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return false;
      const registration = await navigator.serviceWorker.getRegistration('/');
      return Boolean(registration);
    });

    // Registration is async; wait briefly after page load
    await page.waitForTimeout(500);
    const swRegisteredAfterWait = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return false;
      const registration = await navigator.serviceWorker.getRegistration('/');
      return Boolean(registration);
    });
    expect(swRegistered || swRegisteredAfterWait).toBe(true);
  });
});

const { defaultBrowserType: _browser, ...IPHONE_14 } = devices['iPhone 14'];

test.describe('Native feel on a touch phone', () => {
  test.use({ ...IPHONE_14 });

  test.beforeEach(async ({ page, request }) => {
    await resetE2eDatabase(request);
    await page.goto('/');
  });

  test('platform layer: viewport, theme colour, tap highlight, hover gating, overscroll', async ({ page }) => {
    await expect(page.getByRole('button', { name: /Get Started/i })).toBeVisible({ timeout: 15000 });
    const viewport = await page.locator('meta[name="viewport"]').getAttribute('content');
    expect(viewport).toContain('viewport-fit=cover');
    expect(viewport).not.toMatch(/user-scalable|maximum-scale/);

    const state = await page.evaluate(() => {
      const button = document.querySelector('button')!;
      const style = getComputedStyle(button);
      let ungatedHover = 0;
      const walk = (rules: CSSRuleList, gated: boolean) => {
        for (const rule of Array.from(rules)) {
          if (rule instanceof CSSMediaRule) walk(rule.cssRules, gated || /hover:\s*hover/.test(rule.conditionText));
          else if (rule instanceof CSSStyleRule && rule.selectorText.includes(':hover') && !gated && !rule.selectorText.includes('::-webkit-scrollbar')) ungatedHover++;
        }
      };
      for (const sheet of Array.from(document.styleSheets)) walk(sheet.cssRules, false);
      return {
        tapHighlight: (style as unknown as { webkitTapHighlightColor: string }).webkitTapHighlightColor,
        userSelect: style.userSelect,
        touchAction: style.touchAction,
        overscroll: getComputedStyle(document.documentElement).overscrollBehaviorY,
        themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
        ungatedHover,
      };
    });
    expect(state.tapHighlight).toBe('rgba(0, 0, 0, 0)');
    expect(state.userSelect).toBe('none');
    expect(state.touchAction).toBe('manipulation');
    expect(state.overscroll).toBe('none');
    expect(state.themeColor).toBe('#19171c');
    expect(state.ungatedHover, 'every :hover rule sits inside @media (hover: hover)').toBe(0);
  });

  test('inputs are at least 16px so iOS does not zoom on focus', async ({ page }) => {
    await page.getByRole('button', { name: /Get Started/i }).click();
    await expect(page.locator('#setup-secret')).toBeVisible();
    const size = await page.locator('#setup-secret').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(size).toBeGreaterThanOrEqual(16);
  });

  test('settings dialog locks page scroll and fits the dynamic viewport', async ({ page }) => {
    test.setTimeout(60000);
    await completeSetupWizard(page);
    await expect(page.getByRole('button', { name: 'Spin for a random pick' })).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: 'Settings' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
    const scrollBefore = await page.evaluate(() => window.scrollY);
    await page.mouse.move(4, 4);
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);
    const box = await dialog.boundingBox();
    expect(box!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
    await page.getByRole('button', { name: 'Close settings' }).click();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe('hidden');
  });

  test('every settings tab stays reachable on a narrow phone', async ({ page }) => {
    test.setTimeout(60000);
    await completeSetupWizard(page);
    await page.getByRole('button', { name: 'Settings' }).click();
    const tab = page.getByRole('tab', { name: 'Users' });
    await tab.scrollIntoViewIfNeeded();
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    const box = await tab.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  });
});
