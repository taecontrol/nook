import type { Browser } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchTestBrowser } from '../scripts/lib/test-browser.ts';
import { memoryId, typicalMemories } from './support/memory.ts';
import {
  confirmForget,
  forgetPage,
  forgottenId,
  openForget,
} from './support/memory-forget.ts';

let browser: Browser;
let closeBrowser: (() => Promise<void>) | undefined;
beforeAll(async () => {
  ({ browser, close: closeBrowser } = await launchTestBrowser());
});
afterAll(() => closeBrowser?.());

it.each([false, true])(
  'dismissing an unconfirmed committed forget focuses the neighbor or list heading; last memory=%s',
  async (last) => {
    const visit = await forgetPage(browser, {
      seeds: last ? [typicalMemories[0]] : typicalMemories,
    });
    try {
      const { page } = visit;
      await openForget(page);
      await page.route('**/api/memories/*?expectedVersion=*', async (route) => {
        expect((await route.fetch()).status()).toBe(204);
        await route.abort();
      });
      await page.route(`**/api/memories/${forgottenId}`, (route) =>
        route.abort(),
      );
      await confirmForget(page);
      const alert = page.getByRole('alert').filter({
        hasText: 'Forget not confirmed',
      });
      await alert.waitFor();
      // Finish the real post-write list refetch before dismissing its notice.
      await page.waitForLoadState('networkidle');
      expect(
        await page.locator(`[data-memory-row="${forgottenId}"]`).count(),
      ).toBe(0);
      await alert.getByRole('button', { name: 'Dismiss', exact: true }).click();
      await alert.waitFor({ state: 'hidden' });
      const destination = page.locator(
        last
          ? '[data-memory-list-heading]'
          : `[data-memory-row="${memoryId(2)}"]`,
      );
      await expect
        .poll(() => destination.evaluate((el) => document.activeElement === el))
        .toBe(true);
    } finally {
      await visit.close();
    }
  },
);
