/**
 * SA4E-445 vá 4 (P1) — REPLAY of the VERDICT TOKENS.
 *
 * THE MEASURED DEFECTS:
 *   1. the verdict tokens were matched CASE-INSENSITIVELY ⇒ the prose
 *      "I confirmed via read_code_block" flipped a REFUTED scope to VERIFIED;
 *   2. a report with 1 [CORRECTED] + 1 [REFUTED] was published as REFUTED ⇒
 *      the corrected finding was wiped out;
 *   3. `isRefutedReport` demanded the sentinel `FINDINGS: 0` ⇒ a verifier that
 *      refuted a FABRICATED file but ended with `FINDINGS: 1` never reached
 *      the REFUTED state (the host stamped it UNVERIFIED).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { scopeStatus } from '../peer/worker-findings-status.js';
import { verifyFinding } from '../peer/finding-verify.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';

/** The approved temp root (never the repo). */
const TMP_ROOT = path.join(os.tmpdir(), 'opencode');
/** The repo root — the fixtures are the REAL files. */
const REPO = path.resolve(__dirname, '../../../../');
let tmp = '';

beforeAll(() => {
  fs.mkdirSync(TMP_ROOT, { recursive: true });
  tmp = fs.mkdtempSync(path.join(TMP_ROOT, 'sa4e-445-verdict-'));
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

/** The status of a scope whose verifier body is `body`. */
function statusOfVerifierBody(body: string, declaredCount: number): string {
  const local = localBody(`v-${Math.random().toString(36).slice(2)}.md`, body);
  const review = row({ scope: 'backend/src/x.ts', kbId: 11, declaredCount: 1, verifiedCount: 1 });
  const verifier = row({
    scope: 'backend/src/x.ts (verify)', round: 2, verifier: true, kbId: 12,
    declaredCount, localPath: local,
  });
  return scopeStatus(verifier, [review, verifier]);
}

describe('bug 3a — the prose "confirmed" is not a CONFIRMED verdict', () => {
  it('a REFUTED finding that mentions "I confirmed" stays REFUTED', () => {
    const body = [
      "Finding 1 is **REFUTED** — I confirmed via read_code_block that parseInt handles '-5'.",
      '',
      'FINDINGS: 1',
    ].join('\n');
    expect(statusOfVerifierBody(body, 1)).toBe('REFUTED');
  });
});

describe('bug 3b — a CORRECTED finding is not a refutation', () => {
  it('a report with 1 CORRECTED + 1 REFUTED is VERIFIED (the finding survives)', () => {
    const body = [
      'Finding 1: [CORRECTED] at a.ts:10',
      'Finding 2: [REFUTED]',
      '',
      'FINDINGS: 1',
    ].join('\n');
    expect(statusOfVerifierBody(body, 1)).toBe('VERIFIED');
  });
});

describe('bug 3c — a refutation does not need the sentinel FINDINGS: 0', () => {
  const report = [
    'FINDING: backend/src/modules/pega/expression/ExpressionAstBuilder.ts:118 — the builder appends the node.',
    'The cited file fake.ts does not exist on disk — REFUTED.',
    '',
    'FINDINGS: 1',
  ].join('\n');

  it('verifyFinding marks the refutation as verified (the real file exists)', () => {
    const v = verifyFinding(report, REPO);
    expect(v.verified).toBe(true);
    expect(v.noFindings).toBeUndefined();
  });

  it('the scope of the refutation is REFUTED', () => {
    const local = localBody('verifier-refuted-fake.md', report);
    const review = row({ scope: 'backend/src/x.ts', kbId: 21, declaredCount: 1, verifiedCount: 1 });
    const verifier = row({
      scope: 'backend/src/x.ts (verify)', round: 2, verifier: true, kbId: 22,
      declaredCount: 1, verified: true, localPath: local,
    });
    expect(scopeStatus(verifier, [review, verifier])).toBe('REFUTED');
  });
});
