/**
 * E2E UI Tests — Admin Portal (Playwright): Migrations page (SA4E-479 FEAT-003).
 * Screen inventory S1-S6 of the TDD section 10: list, plan panel, confirm dialog (disabled
 * until the typed name matches), running job, verified state and inline refusal errors.
 *
 * Run: npm run test:e2e-ui (or: npx playwright test) — needs a live server (the same
 * prerequisite as every admin-ui.* suite; see admin-ui.fixtures.ts for the suffix rules).
 */
import { test, expect } from '@playwright/test';
import { login } from './admin-ui.fixtures.js';

const MIGRATIONS_NAV = '.nav-item:has-text("Migrations")';

test.describe('Migrations', () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
    await page.locator(MIGRATIONS_NAV).click();
    await page.waitForTimeout(800);
  });

  // S1 — the list
  test('S1: renders the target banner and the 8-row registry list', async ({ page }) => {
    await expect(page.locator('h2:has-text("Migrations")')).toBeVisible();
    await expect(page.locator('.card:has-text("Target")')).toBeVisible();
    const rows = page.locator('tbody tr');
    await expect(rows).toHaveCount(8, { timeout: 8000 });
    await expect(rows.first()).toContainText('m009-backlog-schema');
    await expect(rows.first()).toContainText('SA4E-468');
  });

  // S2 — the plan panel
  test('S2: planning a migration shows the hash, effects and SQL', async ({ page }) => {
    const row = page.locator('tbody tr', { hasText: 'm022-generation-tables' });
    await row.locator('button:has-text("Plan")').click();
    await expect(page.locator('.card:has-text("Plan — m022-generation-tables")')).toBeVisible({ timeout: 8000 });
    await expect(page.locator('code').filter({ hasText: /^[a-f0-9]{64}$/ }).first()).toBeVisible();
    await expect(page.locator('pre')).toBeVisible();
  });

  // S3 — the confirmation dialog: Confirm stays disabled until the typed name matches
  test('S3: Confirm is disabled until the typed database name matches the target', async ({ page }) => {
    const row = page.locator('tbody tr', { hasText: 'm022-generation-tables' });
    await row.locator('button:has-text("Plan")').click();
    await expect(row.locator('button:has-text("Apply")')).toBeEnabled({ timeout: 8000 });
    await row.locator('button:has-text("Apply")').click();
    const dialog = page.locator('.modal-content:has-text("Apply m022-generation-tables")');
    await expect(dialog).toBeVisible();
    const confirm = dialog.locator('button:has-text("Confirm apply")');
    await expect(confirm).toBeDisabled();
    const database = await page.locator('.card:has-text("Target") strong').first().innerText();
    await dialog.locator('input').fill('wrong-name');
    await expect(confirm).toBeDisabled();
    await dialog.locator('input').fill(database.trim());
    await expect(confirm).toBeEnabled();
  });

  // S6 — inline refusal errors (code + message), driven by a stubbed 403 response
  test('S6: a refused apply shows the error code and message inline', async ({ page }) => {
    await page.route('**/api/admin/migrations/*/apply', (route) => route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'PROD_UI_DISABLED', message: 'allowUiProdMigrations is off', details: {} }),
    }));
    const row = page.locator('tbody tr', { hasText: 'm022-generation-tables' });
    await row.locator('button:has-text("Plan")').click();
    await expect(row.locator('button:has-text("Apply")')).toBeEnabled({ timeout: 8000 });
    await row.locator('button:has-text("Apply")').click();
    const dialog = page.locator('.modal-content:has-text("Apply m022-generation-tables")');
    const database = await page.locator('.card:has-text("Target") strong').first().innerText();
    await dialog.locator('input').fill(database.trim());
    await dialog.locator('button:has-text("Confirm apply")').click();
    await expect(page.locator('.modal-error:has-text("PROD_UI_DISABLED")')).toBeVisible({ timeout: 8000 });
    await expect(page.locator('.modal-error:has-text("allowUiProdMigrations is off")')).toBeVisible();
  });

  // The backup panel reflects the server capability (S1 support element)
  test('backup panel shows the capability and the record buttons', async ({ page }) => {
    await expect(page.locator('.card:has-text("Backup")')).toBeVisible();
    await expect(page.locator('button:has-text("Record backup")')).toBeVisible();
  });
});