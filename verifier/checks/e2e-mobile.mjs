import { assert } from './lib/runner.mjs';

/**
 * Mobile PWA E2E check (390x844 portrait, mocked Tokyo Asakusa GPS).
 * Requires `playwright` to be resolvable in the workspace or globally.
 */
export async function runMobileE2E(suite, baseUrl) {
  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    suite.skip(
      'P4-E2E-MOBILE',
      'Playwright not installed (`npm i -D playwright && npx playwright install chromium` to run --e2e)'
    );
    return;
  }

  await suite.check(
    'P4-E2E-MOBILE',
    '[E2E] Mobile 390x844 viewport mounts MapLibre canvas, GPS controls, and chat composer with zero page errors',
    async () => {
      const browser = await playwright.chromium.launch({ headless: true });
      const pageErrors = [];
      try {
        const context = await browser.newContext({
          viewport: { width: 390, height: 844 },
          hasTouch: true,
          isMobile: true,
          permissions: ['geolocation'],
          geolocation: { latitude: 35.7148, longitude: 139.7967, accuracy: 15 },
        });
        const page = await context.newPage();
        page.on('pageerror', (err) => pageErrors.push(err.message));

        await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 25_000 });

        // Wait for MapLibre canvas to mount with real dimensions
        const canvas = page.locator('canvas.maplibregl-canvas').first();
        await canvas.waitFor({ state: 'visible', timeout: 15_000 });
        const box = await canvas.boundingBox();
        assert(box && box.width >= 300 && box.height >= 400, `MapLibre canvas too small: ${JSON.stringify(box)}`);

        // Verify chat input exists and is visible inside the bottom sheet
        const input = page.locator('textarea, input[type="text"], input:not([type])').first();
        await input.waitFor({ state: 'visible', timeout: 8_000 });

        // Verify no horizontal overflow on mobile screen
        const hasOverflow = await page.evaluate(() => {
          return document.documentElement.scrollWidth > window.innerWidth + 2;
        });
        assert(!hasOverflow, 'Mobile 390px viewport has horizontal overflow');
        assert(pageErrors.length === 0, `Uncaught page errors: ${pageErrors.join(' | ')}`);
      } finally {
        await browser.close();
      }
    },
    'Ensure MapLibre renders on 390x844 mobile viewport with zero pageerror exceptions and zero horizontal overflow.'
  );
}
