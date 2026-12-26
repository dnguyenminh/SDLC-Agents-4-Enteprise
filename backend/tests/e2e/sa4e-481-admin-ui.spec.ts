/**
 * SA4E-481: Playwright E2E-UI tests (10 TCs) for Admin Portal Active Refs tab.
 * Spawns an ephemeral Hono + SQLite server via tsx unless E2E_BASE_URL is provided.
 * Destructive `dryRun: false` test (E2E-UI-09) auto-skips against external E2E_BASE_URL.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { makePreviewBody, mockActiveRefs, mockFinalize, openActiveRefs, resolveChromiumPath } from './sa4e-481-admin-ui.helpers.js';

const chromeExe = resolveChromiumPath();
if (chromeExe) test.use({ launchOptions: { executablePath: chromeExe } });

interface ServerInfo { baseUrl: string; ownerToken: string; otherToken: string; adminToken: string; }

const EXTERNAL_URL = process.env.E2E_BASE_URL || '';
const EXTERNAL_TOKEN = process.env.E2E_BEARER_TOKEN || '';
let child: ChildProcess | null = null;
let srv: ServerInfo;

function spawnEphemeralCli(): Promise<ServerInfo> {
  const tsxCli = [resolve('node_modules/tsx/dist/cli.mjs'), resolve('../node_modules/tsx/dist/cli.mjs')].find(existsSync) || 'tsx';
  const entry = existsSync(resolve('tests/e2e/sa4e-481-server-cli.ts')) ? 'tests/e2e/sa4e-481-server-cli.ts' : 'backend/tests/e2e/sa4e-481-server-cli.ts';
  return new Promise((resolveDone, reject) => {
    child = spawn(process.execPath, [tsxCli, entry], { cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe'] });
    let buf = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      buf += chunk.toString();
      const idx = buf.indexOf('READY:');
      if (idx >= 0 && buf.includes('\n', idx)) resolveDone(JSON.parse(buf.slice(idx + 6, buf.indexOf('\n', idx))) as ServerInfo);
    });
    child.once('error', reject);
    child.once('exit', (code) => { if (!srv) reject(new Error(`Server exited early: ${code} ${buf}`)); });
  });
}

test.beforeAll(async () => {
  srv = EXTERNAL_URL
    ? { baseUrl: EXTERNAL_URL, ownerToken: EXTERNAL_TOKEN, otherToken: EXTERNAL_TOKEN, adminToken: EXTERNAL_TOKEN }
    : await spawnEphemeralCli();
});
test.afterAll(() => { if (child) child.kill('SIGTERM'); });

const ownerSession = () => ({ token: srv.ownerToken, user: { id: 'owner-1', username: 'owner-1', permissions: ['KB_READ'] }, projectId: 'sa4e' });
const otherSession = () => ({ token: srv.otherToken, user: { id: 'other-2', username: 'other-2', permissions: ['KB_READ'] }, projectId: 'sa4e' });
const adminSession = () => ({ token: srv.adminToken, user: { id: 'admin-1', username: 'admin-1', permissions: ['KB_READ', 'KB_MANAGE'] }, projectId: 'sa4e' });

test.describe('SA4E-481 Admin Portal Active Refs (E2E-UI-01..10)', () => {
  // E2E-UI-01: Tab role/aria/keyboard nav + active refs table columns & counts
  test('E2E-UI-01: Active Refs tab renders table, counts, and keyboard navigation', async ({ page }) => {
    await openActiveRefs(page, srv.baseUrl, adminSession());
    const tab = page.getByRole('tab', { name: 'Active Refs' });
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('tab', { name: 'Entries' }).focus();
    await page.keyboard.press('Enter');
    await expect(tab).toHaveAttribute('aria-selected', 'false');
    await tab.focus();
    await page.keyboard.press(' ');
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    const row = page.locator('tbody tr', { hasText: 'SA4E-481' });
    await expect(row).toBeVisible();
    await expect(row).toContainText('owner-1');
    await expect(page.locator('tbody')).not.toContainText('notes/p.md');
  });

  // E2E-UI-02: Safety banner text on list and inside Promote & Clean dialog
  test('E2E-UI-02: displays personal notes safety banner on list and dialog', async ({ page }) => {
    await openActiveRefs(page, srv.baseUrl, adminSession());
    await expect(page.getByText('Personal notes (ref_name IS NULL) are excluded from this list and are never touched by Promote & Clean.')).toBeVisible();
    await page.locator('tbody tr', { hasText: 'SA4E-481' }).getByRole('button', { name: 'Promote & Clean' }).click();
    await expect(page.locator('#promote-clean-safety')).toHaveText('Personal notes (ref_name IS NULL) are never touched.');
  });

  // E2E-UI-03: Client-side filter + Include archived toggle + empty state
  test('E2E-UI-03: filters client-side, toggles includeArchived, renders empty state', async ({ page }) => {
    const requestedUrls: string[] = [];
    page.on('request', (r) => { if (r.url().includes('/api/kb/refs/active')) requestedUrls.push(r.url()); });
    await openActiveRefs(page, srv.baseUrl, adminSession());
    await page.locator('input[type="checkbox"]').first().check();
    await expect(page.locator('tbody tr', { hasText: 'feat/archived' })).toBeVisible();
    expect(requestedUrls.some((u) => u.includes('includeArchived=true'))).toBe(true);
    await page.locator('input[placeholder*="Filter by ref_name"]').fill('no-such-branch-xyz');
    await expect(page.getByText('No active feature-branch refs for this project.')).toBeVisible();
  });

  // E2E-UI-04: Clicking Promote & Clean auto-calls dryRun:true and renders 4 KPI tiles
  test('E2E-UI-04: dialog auto-calls dryRun:true and displays 4 KPI tiles', async ({ page }) => {
    let seenDryRun: unknown = null;
    await mockFinalize(page, 200, makePreviewBody(), (body) => { seenDryRun = body.dryRun; });
    await openActiveRefs(page, srv.baseUrl, adminSession());
    await page.locator('tbody tr', { hasText: 'SA4E-481' }).getByRole('button', { name: 'Promote & Clean' }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg).toBeVisible();
    await expect(dlg.getByText('Promote', { exact: true })).toBeVisible();
    await expect(dlg.getByText('Supersede', { exact: true })).toBeVisible();
    await expect(dlg.getByText('Archive', { exact: true })).toBeVisible();
    await expect(dlg.getByText('Snapshots', { exact: true })).toBeVisible();
    expect(seenDryRun).toBe(true);
  });

  // E2E-UI-05: Tier 1 (git-remote) green badge & checkbox enables blue Confirm
  test('E2E-UI-05: Tier 1 git-remote badge enables primary Confirm after checkbox', async ({ page }) => {
    await mockFinalize(page, 200, makePreviewBody({ verificationSource: 'git-remote', mergeStatus: 'merged' }));
    await openActiveRefs(page, srv.baseUrl, adminSession());
    await page.locator('tbody tr', { hasText: 'SA4E-481' }).getByRole('button', { name: 'Promote & Clean' }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg.locator('.badge-green')).toContainText('git-remote');
    await expect(dlg.locator('#exact-ref-input')).toHaveCount(0);
    const confirm = dlg.getByRole('button', { name: 'Promote & Clean' });
    await expect(confirm).toBeDisabled();
    await dlg.locator('input[type="checkbox"]').check();
    await expect(confirm).toBeEnabled();
    await expect(confirm).toHaveClass(/btn-primary/);
  });

  // E2E-UI-06: Tier 2 (client-git) yellow badge & checkedBy visible
  test('E2E-UI-06: Tier 2 client-git badge shows checkedBy and enables Confirm', async ({ page }) => {
    const body = makePreviewBody({
      verificationSource: 'client-git', mergeStatus: 'merged',
      evidence: { mergeCommitSha: '1234567890abcdef', mergedAt: '2026-12-27T01:00:00Z', prUrl: null, checkedBy: 'owner-1' },
    });
    await mockFinalize(page, 200, body);
    await openActiveRefs(page, srv.baseUrl, ownerSession());
    await page.locator('tbody tr', { hasText: 'SA4E-481' }).getByRole('button', { name: 'Promote & Clean' }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg.locator('.badge-yellow')).toContainText('client-git');
    await expect(dlg).toContainText('owner-1');
    await dlg.locator('input[type="checkbox"]').check();
    await expect(dlg.getByRole('button', { name: 'Promote & Clean' })).toBeEnabled();
  });

  // E2E-UI-07: Tier 3 (manual-override) red badge + case-sensitive ref_name gate
  test('E2E-UI-07: manual-override locks Confirm until checkbox and exact ref_name', async ({ page }) => {
    await mockFinalize(page, 200, makePreviewBody({ verificationSource: 'manual-override', mergeStatus: 'unverified' }));
    await openActiveRefs(page, srv.baseUrl, adminSession());
    await page.locator('tbody tr', { hasText: 'SA4E-481' }).getByRole('button', { name: 'Promote & Clean' }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg.locator('.badge-red')).toContainText('manual-override');
    const confirm = dlg.getByRole('button', { name: 'Promote & Clean' });
    await expect(confirm).toHaveClass(/btn-danger/);
    await dlg.locator('input[type="checkbox"]').check();
    await dlg.locator('#exact-ref-input').fill('sa4e-481');
    await expect(confirm).toBeDisabled();
    await dlg.locator('#exact-ref-input').fill('SA4E-481 ');
    await expect(confirm).toBeDisabled();
    await dlg.locator('#exact-ref-input').fill('SA4E-481');
    await expect(confirm).toBeEnabled();
  });

  // E2E-UI-08: Non-owner disabled button + simulated 403 DIALOG_FORBIDDEN
  test('E2E-UI-08: non-owner button disabled and 403 locks dialog Confirm', async ({ page }) => {
    await openActiveRefs(page, srv.baseUrl, otherSession());
    const btn = page.locator('tbody tr', { hasText: 'SA4E-481' }).getByRole('button', { name: 'Promote & Clean' });
    await expect(btn).toBeDisabled();
    await expect(btn).toHaveAttribute('title', /Requires branch owner/);
    await mockFinalize(page, 403, { error: { code: 'KB_FINALIZE_FORBIDDEN', message: 'Denied' } });
    await openActiveRefs(page, srv.baseUrl, adminSession());
    await page.locator('tbody tr', { hasText: 'SA4E-481' }).getByRole('button', { name: 'Promote & Clean' }).click();
    await expect(page.locator('.modal-error')).toContainText('KB_FINALIZE_FORBIDDEN');
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Promote & Clean' })).toBeDisabled();
  });

  // E2E-UI-09: Execute dryRun:false on ephemeral SQLite server -> auditId + refresh
  test('E2E-UI-09: executes Promote & Clean (dryRun:false) and shows auditId', async ({ page }) => {
    test.skip(Boolean(EXTERNAL_URL), 'Skipped against external E2E_BASE_URL to protect prod DB');
    let seenKey = '';
    page.on('request', (r) => {
      if (r.url().endsWith('/api/kb/refs/finalize') && r.headers()['idempotency-key']) seenKey = r.headers()['idempotency-key'];
    });
    await openActiveRefs(page, srv.baseUrl, adminSession());
    await page.locator('tbody tr', { hasText: 'SA4E-481' }).getByRole('button', { name: 'Promote & Clean' }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg.locator('.badge-green')).toBeVisible();
    await dlg.locator('input[type="checkbox"]').check();
    await dlg.getByRole('button', { name: 'Promote & Clean' }).click();
    await expect(dlg).toContainText('Promote & Clean completed');
    await expect(dlg).toContainText('Audit ID:');
    expect(seenKey.length).toBeGreaterThan(0);
  });

  // E2E-UI-10: Cancel/Escape zero writes + error & Retry recovery on list fetch
  test('E2E-UI-10: Cancel/Escape sends zero writes and list error supports Retry', async ({ page }) => {
    let writeCount = 0;
    await mockFinalize(page, 200, makePreviewBody(), (body) => { if (body.dryRun === false) writeCount += 1; });
    await openActiveRefs(page, srv.baseUrl, adminSession());
    await page.locator('tbody tr', { hasText: 'SA4E-481' }).getByRole('button', { name: 'Promote & Clean' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(writeCount).toBe(0);
    await mockActiveRefs(page, 500, { error: { code: 'BOOM', message: 'Temporary error' } });
    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect(page.locator('.modal-error')).toContainText('BOOM');
    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
  });
});
