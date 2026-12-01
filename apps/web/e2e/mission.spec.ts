import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS_DIR || 'test-results';

test('CEO sets up the company, connects a model, runs a mission and approves an email', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // First run: create the owner account.
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Set up your company' })).toBeVisible();
  await page.getByLabel('Your name').fill('Avery');
  await page.getByLabel('Company').fill('Kinetic Studio');
  await page.getByLabel('Email').fill('ceo@example.com');
  await page.getByLabel('Password').fill('correct horse battery');
  await page.getByRole('button', { name: 'Create company' }).click();

  // No model yet: the product says so instead of pretending.
  await expect(page.getByText('Connect a model to start.')).toBeVisible();
  await expect(page.locator('.tag[data-state="offline"]')).toHaveCount(5);

  // Workforce: connect the scripted dev model and assign it to every agent.
  await page.getByRole('link', { name: 'Workforce', exact: true }).click();
  await page.getByLabel('Provider').selectOption('openai');
  await page.getByLabel('Name').fill('Mock model (dev only)');
  await page.getByLabel('API key').fill('mock-key-not-secret');
  await page.getByLabel('Base URL (optional)').fill('http://127.0.0.1:4012/v1');
  await page.getByRole('button', { name: 'Add connection' }).click();
  await expect(page.getByText('Mock model (dev only)', { exact: true })).toBeVisible();
  await expect(page.getByText('mock-key-not-secret')).toHaveCount(0);
  for (const id of ['atlas', 'forge', 'scout', 'pulse', 'ledger']) {
    await page.locator(`#c-${id}`).selectOption({ label: 'Mock model (dev only) (OpenAI-compatible)' });
    await page.locator(`#m-${id}`).fill('nexus-mock');
    await page.locator('.cfg').filter({ has: page.locator(`#c-${id}`) }).getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('.cfg').filter({ has: page.locator(`#c-${id}`) }).getByText('Ready')).toBeVisible();
  }
  await page.screenshot({ path: `${SHOTS}/ui-workforce.png` });

  // Command: launch the mission.
  await page.getByRole('link', { name: 'Command', exact: true }).click();
  await expect(page.getByText('Connect a model to start.')).toHaveCount(0);
  await page.getByLabel('What should your team do?').fill('Build a premium website for my physiotherapy client and prepare a marketing strategy.');
  await page.getByRole('button', { name: 'Launch mission' }).click();
  await expect(page.locator('.hero h1')).toContainText('physiotherapy');

  // Real work shows up: plan, live activity, a browsing frame on SCOUT's screen.
  await expect(page.locator('.trow')).toHaveCount(5, { timeout: 60_000 });
  await expect(page.locator('[data-agent="scout"] .mini img')).toBeVisible({ timeout: 90_000 });
  await page.screenshot({ path: `${SHOTS}/ui-stage-live.png` });

  // LEDGER asks; approve from the card.
  const ask = page.getByRole('dialog').filter({ hasText: 'needs your approval' });
  await expect(ask).toBeVisible({ timeout: 120_000 });
  await page.screenshot({ path: `${SHOTS}/ui-approval.png` });
  await ask.getByRole('button', { name: 'Approve' }).click();
  await expect(ask).toHaveCount(0);

  // Completion: report card with ATLAS's report.md.
  await expect(page.getByRole('heading', { name: 'Ready for review' })).toBeVisible({ timeout: 240_000 });
  await expect(page.locator('.done-card .report')).toContainText('Mission report');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${SHOTS}/ui-complete.png` });
  await page.getByRole('button', { name: 'Close' }).click();

  // Deliverables and file viewer with version history.
  await page.locator('#deliverables').scrollIntoViewIfNeeded();
  await expect(page.locator('.file', { hasText: 'site/booking.js' })).toBeVisible();
  await page.locator('#team').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/ui-team.png` });
  await page.locator('.file', { hasText: 'site/booking.js' }).click();
  await expect(page.locator('.drawer pre')).toContainText('validPhone');
  await expect(page.locator('.drawer .versions button')).toHaveCount(2);
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.trow.completed')).toHaveCount(5);

  // Library and Insights read real data.
  await page.getByRole('link', { name: 'Library', exact: true }).click();
  await expect(page.locator('.file', { hasText: 'report.md' })).toBeVisible();
  await page.getByRole('link', { name: 'Insights', exact: true }).click();
  await expect(page.locator('.tile', { hasText: 'Tasks completed' }).locator('.v')).toHaveText('5');
  await page.screenshot({ path: `${SHOTS}/ui-insights.png` });

  expect(errors, errors.join('\n')).toEqual([]);
});
