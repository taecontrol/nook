import type { Browser } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchTestBrowser } from '../scripts/lib/test-browser.ts';
import { machineCreate, machineCreateInput } from './support/agent-create.ts';
import { auditNow, fetchValues } from './support/audit.ts';
import {
  auditEntries,
  selectAudit,
  visitAudit,
} from './support/audit-browser.ts';
import { issueGrant } from './support/grants.ts';
import { expectNoOverflow } from './support/page-checks.ts';

let browser: Browser;
let closeBrowser: () => Promise<void>;
beforeAll(async () => {
  ({ browser, close: closeBrowser } = await launchTestBrowser());
});
afterAll(async () => {
  await closeBrowser?.();
});
const created = {
  name: 'NEW_PROVIDER_TOKEN_FOR_BILLING_SERVICE_PRODUCTION_DEPLOYS',
  purpose:
    'token from provider setup for the billing-service production deploy pipeline '
      .repeat(2)
      .trim(),
  workingDirectory: `/synthetic/projects/${'billing-service-production/'.repeat(45)}`,
};
it.each([
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
])(
  'E22: creations share the chronological ledger and filters, without executable/run details ($width)',
  async (viewport) => {
    const visit = await visitAudit(browser, {
      count: 1,
      viewport,
      configure: async (_page, app, seeded) => {
        expect(
          (await machineCreate(app, seeded.token, machineCreateInput(created)))
            .status,
        ).toBe(201);
        const limited = await issueGrant(app, ['work/acme']);
        expect(
          (
            await fetchValues(app, limited.token, {
              secrets: ['personal/finances/PLAID_SECRET'],
            })
          ).status,
        ).toBe(403);
        const db = await app.mf.getD1Database('DB');
        await db
          .prepare("UPDATE audit_entries SET at=? WHERE outcome='created'")
          .bind(new Date(auditNow.getTime() - 1000).toISOString())
          .run();
        await db
          .prepare("UPDATE audit_entries SET at=? WHERE outcome='denied'")
          .bind(new Date(auditNow.getTime() - 2000).toISOString())
          .run();
      },
    });
    try {
      const { page } = visit;
      await expect.poll(() => auditEntries(page).count()).toBe(3);
      const texts = await auditEntries(page).allTextContents();
      expect(texts[0]).toContain('Delivered');
      expect(texts[1]).toContain('Created');
      expect(texts[2]).toContain('Denied');
      const row = auditEntries(page).nth(1);
      await row.getByRole('button', { name: /Show details/ }).click();
      const details = await row.innerText();
      await expectNoOverflow(page);
      for (const fact of [
        'Secret',
        'Recorded',
        'Machine',
        'Purpose',
        'Working directory',
        `work/acme/${created.name}`,
        created.workingDirectory,
      ])
        expect(details).toContain(fact);
      expect(
        (await row
          .getByText('Machine', { exact: true })
          .locator('..')
          .locator('dd')
          .innerText()) === 'work-laptop',
      ).toBe(true);
      expect(
        (await row
          .getByText('Purpose', { exact: true })
          .locator('..')
          .locator('dd')
          .innerText()) === created.purpose,
      ).toBe(true);
      expect(
        (await row.locator('dl time').getAttribute('datetime')) ===
          new Date(auditNow.getTime() - 1000).toISOString(),
      ).toBe(true);
      expect(/Executable|\bRun\b|undefined/.test(details)).toBe(false);
      await row.getByRole('link', { name: 'Activity for this secret' }).click();
      await expect.poll(() => auditEntries(page).count()).toBe(1);
      expect(await auditEntries(page).first().innerText()).toContain('Created');
      await selectAudit(page, 'Secret', 'All secrets');
      await selectAudit(page, 'Bucket', 'work/acme');
      await expect.poll(() => auditEntries(page).count()).toBe(2);
      expect(
        (await auditEntries(page).allTextContents()).some((text) =>
          text.includes('Created'),
        ),
      ).toBe(true);
      await expectNoOverflow(page);
    } finally {
      await visit.close();
    }
  },
);
it('E23: fresh Audit explains uses and creations without adding a kind control', async () => {
  const visit = await visitAudit(browser, { count: 0 });
  try {
    const { page } = visit;
    await page.getByText('No secret activity yet', { exact: true }).waitFor();
    expect(await page.locator('h1 + p').innerText()).toContain(
      'Every secret use, creation, and reveal, newest first.',
    );
    expect(
      await page.locator('[data-slot="empty-description"]').innerText(),
    ).toContain('nook vault create');
    expect(
      await page.locator('[data-slot="empty-description"]').innerText(),
    ).toMatch(/reveal/i);
    expect(await page.getByRole('combobox').count()).toBe(2);
    expect(
      await page
        .getByRole('heading', { name: 'Audit', exact: true })
        .locator('..')
        .getByRole('button')
        .count(),
    ).toBe(0);
  } finally {
    await visit.close();
  }
});
