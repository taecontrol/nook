import type { Browser } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchTestBrowser } from '../scripts/lib/test-browser.ts';
import { createAuthorization, ownerRuntime } from './support/authorizations.ts';
import { closeBrowserPage } from './support/buckets-browser.ts';
import { runtime } from './support/runtime.ts';

let browser: Browser;
let closeBrowser: (() => Promise<void>) | undefined;
beforeAll(async () => {
  ({ browser, close: closeBrowser } = await launchTestBrowser());
});
afterAll(async () => {
  await closeBrowser?.();
});

it('code entry keeps its eight-character limit, grouped placeholder, and exact sign-in instructions', async () => {
  const app = await ownerRuntime(await runtime());
  const context = await browser.newContext();
  const page = await context.newPage();
  let lookups = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/authorizations/'))
      lookups++;
  });
  try {
    await page.goto(`${app.origin}/cli/authorize`);
    const field = page.getByRole('textbox', {
      name: 'Code from your terminal',
    });
    await field.waitFor();
    const proceed = page.getByRole('button', {
      name: 'Continue',
      exact: true,
    });
    expect(await field.getAttribute('placeholder')).toBe('XXXX-XXXX');
    expect(
      await page.locator('[data-slot="card-description"]').textContent(),
    ).toBe(
      'Run nook login on the machine you want to connect. It prints an 8-letter code. Nothing about the request is shown until the code matches.',
    );
    expect(await proceed.isDisabled()).toBe(true);
    await field.fill(' ab-cd ');
    expect(await field.inputValue()).toBe('ABCD');
    await field.fill(' ab-cd123 ');
    expect(await field.inputValue()).toBe('ABCD-123');
    expect(await proceed.isDisabled()).toBe(true);
    await field.press('Enter');
    expect(lookups).toBe(0);
    await field.fill(' ab-cd!1234extra ');
    expect(await field.inputValue()).toBe('ABCD-1234');
    expect(await proceed.isEnabled()).toBe(true);
    await proceed.click();
    const failure = page.locator('#code-error p');
    await failure.waitFor();
    expect(await failure.textContent()).toBe(
      "The code you entered doesn't match a pending request. Check the code in your terminal and try again. If the request is more than 10 minutes old, run nook login again.",
    );
    expect(lookups).toBe(1);
    const pending = await createAuthorization(app);
    await (await app.mf.getD1Database('DB'))
      .prepare('UPDATE authorizations SET expires_at=0')
      .run();
    await field.fill(pending.userCode);
    await proceed.click();
    await page
      .getByRole('heading', { name: 'This request expired', exact: true })
      .waitFor();
    expect(
      await page.locator('[data-slot="card-description"]').textContent(),
    ).toBe('Requests last 10 minutes. Run nook login again to get a new code.');
  } finally {
    try {
      await closeBrowserPage(page, context);
    } finally {
      await app.close();
    }
  }
});
