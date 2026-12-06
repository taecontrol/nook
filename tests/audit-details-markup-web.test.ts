import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { launchTestBrowser } from '../scripts/lib/test-browser.ts';
import { auditEntries } from './support/audit-browser.ts';
import { closeBrowserPage } from './support/buckets-browser.ts';
import {
  approvalFixture,
  ask,
  decide,
  pending,
  setMark,
} from './support/owner-approval.ts';
import { revealSecret } from './support/reveal.ts';

it('audit filters, location facts and activity links retain their DOM', async () => {
  const browser = await launchTestBrowser();
  const app = await approvalFixture();
  const context = await browser.browser.newContext();
  const page = await context.newPage();
  try {
    await app.setBindings(app.bindings, { cf: { country: 'AR' } });
    await setMark(app);
    const attempt = randomUUID();
    const request = await pending(app, app.token, attempt);
    expect((await decide(app, request.id)).status).toBe(200);
    expect((await ask(app, app.token, attempt)).status).toBe(200);
    expect(
      (
        await revealSecret(app, undefined, {
          'CF-Connecting-IP': '203.0.113.42',
        })
      ).status,
    ).toBe(200);
    await page.goto(`${app.origin}/audit`);
    await expect.poll(() => auditEntries(page).count()).toBe(4);
    const filters = await page.getByRole('combobox').evaluateAll((elements) =>
      elements.map((element) => ({
        container: element.parentElement?.className,
        label: element.previousElementSibling?.outerHTML,
        trigger: element.outerHTML.replace(
          /aria-controls="[^"]+"/g,
          'aria-controls="content"',
        ),
      })),
    );
    expect(filters).toMatchInlineSnapshot(`
      [
        {
          "container": "flex min-w-0 flex-1 flex-col gap-1.5 sm:max-w-64",
          "label": "<label data-slot="label" class="flex items-center gap-2 text-sm leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50" for="audit-bucket">Bucket</label>",
          "trigger": "<button type="button" role="combobox" aria-expanded="false" aria-autocomplete="none" dir="ltr" data-state="closed" data-slot="select-trigger" data-size="default" class="flex items-center justify-between gap-2 rounded-md border border-input bg-transparent px-3 py-2 text-sm whitespace-nowrap shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 data-[placeholder]:text-muted-foreground data-[size=default]:h-9 data-[size=sm]:h-8 *:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-2 dark:bg-input/30 dark:hover:bg-input/50 dark:aria-invalid:ring-destructive/40 [&amp;_svg]:pointer-events-none [&amp;_svg]:shrink-0 [&amp;_svg:not([class*='size-'])]:size-4 [&amp;_svg:not([class*='text-'])]:text-muted-foreground w-full min-w-0" id="audit-bucket"><span data-slot="select-value" style="pointer-events: none;">All buckets</span><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-chevron-down size-4 opacity-50" aria-hidden="true"><path d="m6 9 6 6 6-6"></path></svg></button>",
        },
        {
          "container": "flex min-w-0 flex-1 flex-col gap-1.5 sm:max-w-96",
          "label": "<label data-slot="label" class="flex items-center gap-2 text-sm leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50" for="audit-secret">Secret</label>",
          "trigger": "<button type="button" role="combobox" aria-expanded="false" aria-autocomplete="none" dir="ltr" data-state="closed" data-slot="select-trigger" data-size="default" class="flex items-center justify-between gap-2 rounded-md border border-input bg-transparent px-3 py-2 text-sm whitespace-nowrap shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 data-[placeholder]:text-muted-foreground data-[size=default]:h-9 data-[size=sm]:h-8 *:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-2 dark:bg-input/30 dark:hover:bg-input/50 dark:aria-invalid:ring-destructive/40 [&amp;_svg]:pointer-events-none [&amp;_svg]:shrink-0 [&amp;_svg:not([class*='size-'])]:size-4 [&amp;_svg:not([class*='text-'])]:text-muted-foreground w-full min-w-0" id="audit-secret"><span data-slot="select-value" style="pointer-events: none;">All secrets</span><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-chevron-down size-4 opacity-50" aria-hidden="true"><path d="m6 9 6 6 6-6"></path></svg></button>",
        },
      ]
    `);
    for (const outcome of ['Revealed', 'Approval granted', 'Delivered']) {
      const row = auditEntries(page).filter({
        has: page.getByText(outcome, { exact: true }),
      });
      await row.getByRole('button', { name: /Show details/ }).click();
      if (outcome !== 'Delivered') {
        const facts = await row
          .locator('dl > div')
          .filter({
            has: page.locator('dt', { hasText: /^(IP address|Country)$/ }),
          })
          .evaluateAll((elements) =>
            elements.map((element) => element.outerHTML),
          );
        expect(facts).toEqual([
          '<div class="min-w-0"><dt class="mb-1 text-xs text-muted-foreground">IP address</dt><dd class="text-sm wrap-anywhere"><span class="font-mono">203.0.113.42</span></dd></div>',
          '<div class="min-w-0"><dt class="mb-1 text-xs text-muted-foreground">Country</dt><dd class="text-sm wrap-anywhere">Argentina</dd></div>',
        ]);
      }
      const links = row.getByRole('link', {
        name: /Activity (for this secret|in this bucket)/,
      });
      expect(
        await links.evaluateAll((elements) =>
          elements.map((element) => ({
            parent: element.parentElement?.className,
            html: element.outerHTML,
          })),
        ),
      ).toMatchInlineSnapshot(`
        [
          {
            "html": "<a data-slot="button" data-variant="outline" data-size="sm" class="inline-flex shrink-0 items-center justify-center text-sm font-medium whitespace-nowrap transition-all outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&amp;_svg]:pointer-events-none [&amp;_svg]:shrink-0 [&amp;_svg:not([class*='size-'])]:size-4 border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50 h-8 gap-1.5 rounded-md px-3 has-[&gt;svg]:px-2.5" href="/audit?secret=work%2Facme%2FSTRIPE_KEY">Activity for this secret</a>",
            "parent": "mt-4 flex flex-wrap gap-2",
          },
          {
            "html": "<a data-slot="button" data-variant="ghost" data-size="sm" class="inline-flex shrink-0 items-center justify-center text-sm font-medium whitespace-nowrap transition-all outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&amp;_svg]:pointer-events-none [&amp;_svg]:shrink-0 [&amp;_svg:not([class*='size-'])]:size-4 hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50 h-8 gap-1.5 rounded-md px-3 has-[&gt;svg]:px-2.5" href="/audit?bucket=work%2Facme">Activity in this bucket</a>",
            "parent": "mt-4 flex flex-wrap gap-2",
          },
        ]
      `);
    }
  } finally {
    await closeBrowserPage(page, context);
    await app.close();
    await browser.close();
  }
});
