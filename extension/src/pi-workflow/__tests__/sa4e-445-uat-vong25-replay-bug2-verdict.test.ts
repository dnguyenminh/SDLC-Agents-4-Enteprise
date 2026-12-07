/**
 * SA4E-445 vá 4 (P0, mục 2) — the VERDICT replay of the live session
 * `979fa5f4` (the three false "VERIFIED" scopes + the cut-off section).
 *
 *   2a. a verifier the host itself stamped `verified: false` / `UNVERIFIED`
 *       was published as `VERIFIED (confirmed by verifier)`;
 *   2b. a verifier that REFUTED the only finding but ended with
 *       `FINDINGS: 1` (kb #653432) was published as VERIFIED too;
 *   2c. the scopes that carried the findings AND the verdict were cut off by
 *       the section budget (the long `FINDINGS: 0` scopes ate it).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { scopeStatus } from '../peer/worker-findings-status.js';
import { scopeStatusLabel } from '../session-host/fallback-coordinator-sections.js';
import { findingsDetailSection } from '../session-host/fallback-coordinator-findings.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';

/** The approved temp root (never the repo). */
const TMP_ROOT = path.join(os.tmpdir(), 'opencode');
let tmp = '';

beforeAll(() => {
  fs.mkdirSync(TMP_ROOT, { recursive: true });
  tmp = fs.mkdtempSync(path.join(TMP_ROOT, 'sa4e-445-bug2-'));
});

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** Write a local copy of a worker report and return its path. */
function localBody(name: string, text: string): string {
  const p = path.join(tmp, name);
  fs.writeFileSync(p, text, 'utf8');
  return p;
}

/** One index row of the findings index. */
function row(over: Partial<WorkerFindingIndexEntry> & { scope: string }): WorkerFindingIndexEntry {
  return {
    kbId: 1, role: 'dev-agent', round: 1, verifier: false,
    chars: 120, createdAt: '2026-12-05', ...over,
  };
}

describe('bug 2a — the host verdict outranks the "a verifier ran" fact', () => {
  it('never stamps VERIFIED on a verifier the host marked UNVERIFIED', () => {
    const review = row({ scope: 'backend/src/x.ts', declaredCount: 1, verifiedCount: 1 });
    const verifier = row({
      scope: 'backend/src/x.ts (verify)', round: 2, verifier: true, kbId: 2,
      declaredCount: 0, verified: false,
      systemCheck: '[SYSTEM-CHECK UNVERIFIED — not found: types.ts]',
    });
    const index = [review, verifier];
    expect(scopeStatus(verifier, index)).not.toBe('VERIFIED');
    expect(scopeStatus(verifier, index)).toBe('QUOTE-MATCHED');
  });

  it('a declared-but-unverified scope stays UNVERIFIED', () => {
    const review = row({ scope: 'backend/src/y.ts', declaredCount: 1 });
    const verifier = row({
      scope: 'backend/src/y.ts (verify)', round: 2, verifier: true, kbId: 3,
      declaredCount: 0, verified: false, systemCheck: '[SYSTEM-CHECK UNVERIFIED]',
    });
    expect(scopeStatus(verifier, [review, verifier])).toBe('UNVERIFIED');
  });
});

describe('bug 2b — the verifier body wins over its declared count', () => {
  const body = [
    'The one submitted finding is **REFUTED** — the cited line does not contain the claimed behaviour.',
    '',
    'FINDINGS: 1',
  ].join('\n');

  it('a REFUTED verdict with FINDINGS: 1 is REFUTED, not VERIFIED', () => {
    const local = localBody('verifier-refuted.md', body);
    const review = row({ scope: 'backend/src/x.ts', kbId: 11, declaredCount: 1, verifiedCount: 1 });
    const verifier = row({
      scope: 'backend/src/x.ts (verify)', round: 2, verifier: true, kbId: 12,
      declaredCount: 1, localPath: local,
    });
    const index = [review, verifier];
    expect(scopeStatus(verifier, index)).toBe('REFUTED');
    expect(scopeStatusLabel(verifier, body, index)).toBe('REFUTED (verifier rejected finding)');
  });
});

describe('bug 2c — the scopes with findings survive the section budget', () => {
  it('prints the finding + verdict scopes in full and shortens the FINDINGS: 0 scopes', () => {
    const index: WorkerFindingIndexEntry[] = [];
    for (let i = 0; i < 6; i++) {
      const local = localBody(`zero-${i}.md`, `FINDINGS: 0\n${'x'.repeat(1500)}`);
      index.push(row({ scope: `backend/src/zero-${i}.ts`, kbId: 100 + i, declaredCount: 0, localPath: local }));
    }
    const findingBody = 'FINDING: backend/src/bug.ts:21 — the guard never fires.';
    index.push(row({
      scope: 'backend/src/bug.ts', kbId: 200, declaredCount: 1, verifiedCount: 1,
      localPath: localBody('finding.md', findingBody),
    }));
    const verdictBody = 'The finding is **CONFIRMED** — the guard really never fires.\n\nFINDINGS: 1';
    index.push(row({
      scope: 'backend/src/bug.ts (verify)', kbId: 201, round: 2, verifier: true, declaredCount: 1,
      localPath: localBody('verdict.md', verdictBody),
    }));
    const text = findingsDetailSection(index, '', false).join('\n');
    expect(text).toContain(findingBody);
    expect(text).toContain(verdictBody);
    expect(text).not.toContain('x'.repeat(600));
    expect(text.length).toBeLessThanOrEqual(8300);
  });
});
