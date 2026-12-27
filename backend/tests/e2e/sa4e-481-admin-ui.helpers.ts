/**
 * SA4E-481: Shared Playwright helpers for Admin Portal Active Refs E2E-UI tests.
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';

/** Locate an installed Chromium executable (env override, ms-playwright cache, or system Chrome). */
export function resolveChromiumPath(): string | undefined {
  if (process.env.PLAYWRIGHT_CHROME_PATH && existsSync(process.env.PLAYWRIGHT_CHROME_PATH)) {
    return process.env.PLAYWRIGHT_CHROME_PATH;
  }
  const cacheDir = join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  if (existsSync(cacheDir)) {
    for (const d of readdirSync(cacheDir).filter((n) => n.startsWith('chromium-')).sort().reverse()) {
      const exe = join(cacheDir, d, 'chrome-win64', 'chrome.exe');
      if (existsSync(exe)) return exe;
    }
  }
  const sysChrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  return existsSync(sysChrome) ? sysChrome : undefined;
}

export interface SessionOpts {
  token: string;
  user: { id: string; username: string; permissions: string[]; roles?: string[] };
  projectId?: string;
}

/** Seed localStorage session and navigate directly to KB Management -> Active Refs. */
export async function openActiveRefs(page: Page, baseUrl: string, session: SessionOpts): Promise<void> {
  const pid = session.projectId ?? 'sa4e';
  await page.addInitScript(({ t, u, p }) => {
    localStorage.setItem('admin_token', t);
    localStorage.setItem('admin_user', JSON.stringify(u));
    localStorage.setItem('admin_projectId', p);
  }, { t: session.token, u: session.user, p: pid });
  await page.goto(`${baseUrl}/admin/?projectId=${encodeURIComponent(pid)}`);
  await page.locator('.nav-item:has-text("KB Management")').click();
  await page.getByRole('tab', { name: 'Active Refs' }).click();
}

/** Stub GET /api/kb/refs/active with a custom JSON body and status. */
export async function mockActiveRefs(page: Page, status: number, body: unknown): Promise<void> {
  await page.route('**/api/kb/refs/active**', (route) => route.fulfill({
    status, contentType: 'application/json', body: JSON.stringify(body),
  }));
}

/** Stub POST /api/kb/refs/finalize with a custom handler or JSON payload. */
export async function mockFinalize(
  page: Page,
  status: number,
  body: unknown,
  onCall?: (payload: Record<string, unknown>, headers: Record<string, string>) => void,
): Promise<void> {
  await page.route('**/api/kb/refs/finalize', (route) => {
    const req = route.request();
    if (onCall) onCall(JSON.parse(req.postData() || '{}'), req.headers());
    return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  });
}

/** Build a minimal dry-run preview response for UI badge/gate tests. */
export function makePreviewBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    dryRun: true, idempotentReplay: false, projectId: 'sa4e', refName: 'SA4E-481',
    mergedInto: 'main', mergeStatus: 'merged', verificationSource: 'git-remote',
    override: false, promoteCount: 2, supersedeCount: 1, archiveCount: 3,
    obsoleteSnapshotCount: 4, maskedOnPromoteCount: 0,
    evidence: { mergeCommitSha: 'abcdef1234567890', mergedAt: '2026-12-27T00:00:00Z', prUrl: 'https://github.com/org/repo/pull/481', checkedBy: 'git-remote' },
    auditId: null, snapshotRetention: { status: 'skipped', deletedSnapshots: 0 },
    ...overrides,
  };
}
