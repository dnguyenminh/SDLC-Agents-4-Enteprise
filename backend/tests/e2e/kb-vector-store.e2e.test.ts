/**
 * SA4E-467 — the E2E-API suite of the KB vector store.
 *
 * TDD §13.4 (E-1 … E-16). The API cases run against the REAL server started
 * by the shared E2E global setup (an isolated temp data dir ⇒ SQLite ⇒ the
 * correct `exact_scan_fallback` behaviour, §13.3). The CLI cases run the REAL
 * `kb:vector:*` scripts and assert the contract of §4.8: the mode header, the
 * refusal exit codes and the ZERO-write guarantee.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { BASE_URL } from './setup/e2e-config.js';

const BACKEND_ROOT = path.resolve(__dirname, '..', '..');
const HAS_DB_CONFIG = fs.existsSync(path.join(BACKEND_ROOT, '.code-intel', 'database.json'));
const API = `${BASE_URL}/api/v1/kb/vector`;

/** The admin credentials of the E2E server (the global setup seeds them). */
const ADMIN_USERNAME = 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_INITIAL_PASSWORD || 'test-admin-pw-01';

let accessToken = '';

/** The result of one CLI run. */
interface CliResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Run one `npm run kb:vector:*` alias and capture its output. */
function runCli(alias: string, env: Record<string, string> = {}): Promise<CliResult> {
  return new Promise((resolve) => {
    const child = spawn('npm', ['run', alias], {
      cwd: BACKEND_ROOT,
      env: { ...process.env, ...env },
      shell: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (d) => { stdout += d.toString(); });
    child.stderr?.on('data', (d) => { stderr += d.toString(); });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

/** The first stdout line of a CLI run (the mode header of §4.8). */
function headerOf(result: CliResult): string {
  return result.stdout.split(/\r?\n/).find((l) => l.startsWith('argv:')) ?? '';
}

/** The JSON payload of a CLI run (the report of §4.8.2.2). */
function jsonOf(result: CliResult): any {
  const start = result.stdout.indexOf('{');
  if (start < 0) return null;
  try {
    return JSON.parse(result.stdout.slice(start));
  } catch {
    return null;
  }
}

/** Login and keep the ACCESS JWT (the `jwtAuth` middleware accepts it). */
async function login(): Promise<void> {
  const res = await fetch(`${BASE_URL}/api/admin/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: ADMIN_USERNAME, password: ADMIN_PASSWORD }),
  });
  if (!res.ok) throw new Error(`Admin login failed with status ${res.status}`);
  const body = await res.json() as any;
  accessToken = body.accessToken || body.token || '';
  if (!accessToken) throw new Error('The admin login returned no token');
}

/** Call the KB vector API with the bearer token. */
async function apiCall(pathname: string, token = accessToken): Promise<{ status: number; body: any }> {
  const res = await fetch(`${API}${pathname}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

beforeAll(async () => {
  await login();
});

describe('SA4E-467 E2E — the KB vector endpoints', () => {
  it('E-2 — GET /stats answers 200 with the { data, error } envelope', async () => {
    const { status, body } = await apiCall('/stats');
    expect(status).toBe(200);
    expect(body.error).toBeNull();
    expect(typeof body.data.engine).toBe('string');
    expect(typeof body.data.vectors.totalRows).toBe('number');
  });

  it('E-3 — GET /health answers 200 and reports the exact-scan fallback on SQLite', async () => {
    const { status, body } = await apiCall('/health');
    expect(status).toBe(200);
    expect(body.error).toBeNull();
    expect(typeof body.data.annAvailable).toBe('boolean');
    expect(body.data.mode).toBe('exact_scan_fallback');
    expect(body.data.annAvailable).toBe(false);
  });

  it('E-4 — the degradation is reported, never silent (notes[] is non-empty)', async () => {
    const { body } = await apiCall('/health');
    expect(Array.isArray(body.data.notes)).toBe(true);
    expect(body.data.notes.length).toBeGreaterThan(0);
  });

  it('E-9 — the stats payload exposes the provenance counters of §6.1', async () => {
    const { body } = await apiCall('/stats');
    const data = body.data;
    expect(typeof data.vectors.totalRows).toBe('number');
    expect(typeof data.vectors.staleNeedsReindex).toBe('number');
    expect(typeof data.vectors.withEmbedding).toBe('number');
    expect(typeof data.legacyPool.migrated).toBe('number');
    expect(typeof data.legacyPool.skipped).toBe('number');
    expect(typeof data.legacyPool.skippedByReason).toBe('object');
    expect(typeof data.distinctModels).toBe('number');
    expect(typeof data.hashRowsInOnnxColumn).toBe('number');
    expect(data.legacyTextDrift).toBeDefined();
    expect(typeof data.legacyTextDrift.measured).toBe('boolean');
    if (!data.legacyTextDrift.measured) {
      expect(data.legacyTextDrift.drifted).toBeNull();
      expect(data.legacyTextDrift.driftedRate).toBeNull();
    }
  });

  it('E-10 — the mode header of every CLI run proves the mode that ran', async () => {
    const result = await runCli('kb:vector:migrate:plan', { KB_VECTOR_MODE: 'plan' });
    const header = headerOf(result);
    expect(header).toMatch(
      /^argv: \[.*\] · env: KB_VECTOR_MODE=.* KB_VECTOR_TARGET_DB=.* KB_VECTOR_ALLOW_WRITE=.* KB_VECTOR_ALLOW_PROD=.* KB_VECTOR_BACKUP_VERIFIED=.* · mode: (PLAN|APPLY)$/,
    );
    expect(header).toContain('mode: PLAN');
  });
});

describe('SA4E-467 E2E — the CLI refusals (zero writes)', () => {
  it.skipIf(!HAS_DB_CONFIG)('E-11 — migrate:apply without KB_VECTOR_ALLOW_WRITE exits 2 with one reason line', async () => {
    const result = await runCli('kb:vector:migrate:apply', {
      KB_VECTOR_ALLOW_WRITE: '0', KB_VECTOR_BACKUP_VERIFIED: '1',
    });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('KB_VECTOR_WRITE_NOT_ALLOWED');
    expect(result.stdout).not.toContain('"applied"');
  });

  it.skipIf(!HAS_DB_CONFIG)('E-12 — migrate:apply without KB_VECTOR_BACKUP_VERIFIED exits 2', async () => {
    const result = await runCli('kb:vector:migrate:apply', {
      KB_VECTOR_ALLOW_WRITE: '1', KB_VECTOR_BACKUP_VERIFIED: '0',
    });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('KB_VECTOR_BACKUP_NOT_VERIFIED');
  });

  it('E-13 — a conflicting mode signal exits 2 with KB_VECTOR_MODE_CONFLICT', async () => {
    const result = await runCli('kb:vector:migrate:apply', {
      KB_VECTOR_MODE: 'plan', KB_VECTOR_ALLOW_WRITE: '1', KB_VECTOR_BACKUP_VERIFIED: '1',
    });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('KB_VECTOR_MODE_CONFLICT');
  });

  it('E-14 — MARK_STALE + REQUEUE_STALE together exit 2 (the mutual exclusion)', async () => {
    const result = await runCli('kb:vector:migrate:apply', {
      KB_VECTOR_MARK_STALE: '1', KB_VECTOR_REQUEUE_STALE: '1',
      KB_VECTOR_ALLOW_WRITE: '1', KB_VECTOR_BACKUP_VERIFIED: '1',
    });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('KB_VECTOR_MODE_CONFLICT');
    expect(result.stderr).toContain('KB_VECTOR_MARK_STALE');
    expect(result.stderr).toContain('KB_VECTOR_REQUEUE_STALE');
  });

  it('E-15 — the read-only commands refuse an apply signal (the mode is fixed to PLAN)', async () => {
    for (const alias of ['kb:vector:verify', 'kb:vector:verify:drift', 'kb:vector:benchmark:plan']) {
      const result = await runCli(alias, { KB_VECTOR_MODE: 'apply' });
      expect(result.code, alias).toBe(2);
      expect(result.stderr, alias).toContain('KB_VECTOR_MODE_CONFLICT');
    }
  });

  it.skipIf(!HAS_DB_CONFIG)('E-16 — benchmark:apply without KB_VECTOR_ALLOW_WRITE exits 2 (zero rows seeded)', async () => {
    const result = await runCli('kb:vector:benchmark:apply', {
      KB_VECTOR_ALLOW_WRITE: '0', KB_VECTOR_BACKUP_VERIFIED: '1',
    });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('KB_VECTOR_WRITE_NOT_ALLOWED');
    expect(result.stdout).not.toContain('"seededRows"');
  });
});
