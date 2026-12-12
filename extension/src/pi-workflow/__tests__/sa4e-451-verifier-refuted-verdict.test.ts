/**
 * SA4E-451 — a VERIFIER REFUTED/CORRECTED report must NOT become a
 * "verified finding" (the live E2E `preuat-qwen16k-r16`, the worker row
 * #656668).
 *
 * THE MEASURED DEFECT: the row #656668 carried `verified: true` +
 * `declaredCount: 2` although the verifier CONFIRMED 0 of the 2 findings
 * (CONFIRMED 0 · REFUTED 3 · CORRECTED 2 — BOTH corrected lines are denials)
 * ⇒ the coordinator was forced to report a finding the verifier had rejected
 * ⇒ the scorecard c3 charged I2 (a false positive of the measurement).
 *
 * THE FIX (ONE shared verdict rule + the S2 declared-count semantics):
 *   - `finding-verify-verdict.ts` analyses the verdict tokens of a body ONCE
 *     (a CORRECTED line that DENIES the defect leaves no surviving claim);
 *   - the citation-verification path AND the scope-status path ask THAT rule
 *     (the duplicated copy in `worker-findings-status-states.ts` is gone);
 *   - a fully-refuted verifier row declares 0 surviving findings ⇒ the
 *     `[VERIFIED FINDINGS]` block, the host appendix and the scorecard c3 skip
 *     it (the 6-state scope contract stays intact: `entry.verified` — the
 *     citation-level fact — is NOT touched).
 *
 * THE TWO CONTRACTS THAT MUST NOT BREAK (SA4E-445):
 *   - bug 3b — 1×[CORRECTED] + 1×[REFUTED] ⇒ the scope stays VERIFIED;
 *   - bug 3c — a refutation whose cited file exists stays `verified` at the
 *     CITATION level and its scope is REFUTED.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { analyzeVerdict, isRefutedReport } from '../peer/finding-verify-verdict.js';
import { scopeStatus } from '../peer/worker-findings-status.js';
import { verifyFinding } from '../peer/finding-verify.js';
import { buildVerifiedFindingsBlock } from '../peer/verified-findings-block.js';
import { newIndexEntry } from '../peer/worker-findings-kb-index-entry.js';
import { R16_BODY_656668, r16Rows } from './helpers/sa4e-451-r16-fixtures.js';
import { reingestR16Rows } from './helpers/sa4e-451-r16-replay.js';
import { c3DroppedVerifiedViolations, c3RowOf, gateAndSynthesisGuardsAreIntact, scorecardSourceIsFaithful } from './helpers/sa4e-451-c3-equivalent.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';

/** The approved temp root (never the repo). */
const TMP_ROOT = path.join(os.tmpdir(), 'opencode');
/** The repo root — the citation check runs against the REAL files. */
const REPO = path.resolve(__dirname, '../../../../');

/** One index row of the findings index. */
function row(over: Partial<WorkerFindingIndexEntry> & { scope: string }): WorkerFindingIndexEntry {
  return {
    kbId: 1, role: 'dev-agent', round: 1, verifier: false,
    chars: 120, createdAt: '2026-12-05', ...over,
  };
}

/** Write a local copy of a worker report and return its path. */
function writeBody(name: string, text: string): string {
  fs.mkdirSync(TMP_ROOT, { recursive: true });
  const file = path.join(TMP_ROOT, `sa4e-451-${name}-${Math.random().toString(36).slice(2)}.md`);
  fs.writeFileSync(file, text, 'utf8');
  return file;
}

/** The status of a scope whose verifier body is `body` (the family = review + verifier). */
function statusOfVerifierBody(body: string, declaredCount: number): string {
  const local = writeBody('verifier', body);
  const review = row({ scope: 'backend/src/x.ts', kbId: 11, declaredCount: 1, verifiedCount: 1 });
  const verifier = row({
    scope: 'backend/src/x.ts (verify)', round: 2, verifier: true, kbId: 12,
    declaredCount, localPath: local,
  });
  return scopeStatus(verifier, [review, verifier]);
}

describe('AC-451-1 — ONE shared verdict rule: a verifier that confirms 0 findings', () => {
  it('AC-451-1: the r16 #656668 body confirms 0 findings (C=0 · R=3 · K=2 denials)', () => {
    const v = analyzeVerdict(R16_BODY_656668);
    expect(v.confirmed).toBe(0);
    expect(v.refuted).toBe(3);
    expect(v.corrected).toBe(0);
    expect(v.surviving).toBe(0);
    expect(v.refutedScope).toBe(true);
    expect(isRefutedReport(R16_BODY_656668)).toBe(true);
  });

  it('AC-451-1: BOTH CORRECTED lines of #656668 are denials (the shared vocabulary)', () => {
    const corrected = R16_BODY_656668.split(/\r?\n/).filter((l) => /\bCORRECTED\b/.test(l));
    expect(corrected).toHaveLength(2);
    for (const line of corrected) {
      // a denial leaves NO surviving claim (the shared rule, measured end-to-end)
      const v = analyzeVerdict(line);
      expect(v.corrected).toBe(0);
      expect(v.surviving).toBe(0);
    }
  });

  it('AC-451-1: the scope of the #656668 verifier row is REFUTED (not VERIFIED)', () => {
    const local = writeBody('r16-656668', R16_BODY_656668);
    const verifier = row({
      scope: 'dev-agent → backend/src/modules/pega/expression (verify)', round: 2, verifier: true,
      kbId: 656668, declaredCount: 2, verified: true, localPath: local,
    });
    expect(scopeStatus(verifier, [verifier])).toBe('REFUTED');
  });

  it('AC-451-1: the row is NOT a confirmed finding (0 surviving ⇒ not mandatory)', () => {
    const entry = newIndexEntry(
      { sessionId: 'r16', role: 'dev-agent', scope: 'dev-agent → x (verify)', round: 2, verifier: true },
      R16_BODY_656668, 2, { banner: false, verifiedCount: 0 }, { verified: true, checks: [] }, null, null,
    );
    expect(entry.verified).toBe(true);      // the citation-level fact is untouched
    expect(entry.declaredCount).toBe(0);    // 0 surviving findings
    expect(buildVerifiedFindingsBlock([entry])).toBeUndefined();
  });
});

describe('AC-451-3 — the bug 3b contract (a CORRECTED finding survives)', () => {
  const body = [
    'Finding 1: [CORRECTED] at a.ts:10',
    'Finding 2: [REFUTED]',
    '',
    'FINDINGS: 1',
  ].join('\n');

  it('AC-451-3: 1×[CORRECTED] + 1×[REFUTED] ⇒ the scope stays VERIFIED', () => {
    const v = analyzeVerdict(body);
    expect(v.corrected).toBe(1);
    expect(v.surviving).toBe(1);
    expect(v.refutedScope).toBe(false);
    expect(isRefutedReport(body)).toBe(false);
    expect(statusOfVerifierBody(body, 1)).toBe('VERIFIED');
  });
});

describe('AC-451-4 — the bug 3c contract (the citation level stays verified)', () => {
  const report = [
    'FINDING: backend/src/modules/pega/expression/ExpressionAstBuilder.ts:118 — the builder appends the node.',
    'The cited file fake.ts does not exist on disk — REFUTED.',
    '',
    'FINDINGS: 1',
  ].join('\n');

  it('AC-451-4: the refutation of a real file stays verified (the citation level)', () => {
    const v = verifyFinding(report, REPO);
    expect(v.verified).toBe(true);
    expect(v.noFindings).toBeUndefined();
  });

  it('AC-451-4: the scope of that refutation is REFUTED', () => {
    const local = writeBody('bug3c', report);
    const review = row({ scope: 'backend/src/x.ts', kbId: 21, declaredCount: 1, verifiedCount: 1 });
    const verifier = row({
      scope: 'backend/src/x.ts (verify)', round: 2, verifier: true, kbId: 22,
      declaredCount: 1, verified: true, localPath: local,
    });
    expect(scopeStatus(verifier, [review, verifier])).toBe('REFUTED');
  });
});

describe('AC-451-7 — the measurement is NOT relaxed', () => {
  it('AC-451-7: the scorecard c3 still charges a verified row with declared > 0', () => {
    expect(scorecardSourceIsFaithful()).toBe(true);
    const measured = r16Rows().find((r) => r.kbId === 656668)!;
    const replayed = reingestR16Rows().find((r) => r.kbId === 656668)!;
    const report = 'Báo cáo cuối cùng.';
    const chargedMeasured = c3DroppedVerifiedViolations([c3RowOf(measured, R16_BODY_656668)], report);
    const chargedReplayed = c3DroppedVerifiedViolations([c3RowOf(replayed, R16_BODY_656668)], report);
    expect(chargedMeasured.map((v) => v.kbId)).toEqual([656668]);
    expect(chargedReplayed).toHaveLength(0);
  });

  it('AC-451-7: the G1B / G4 ≥ 85 % / [INCOMPLETE SYNTHESIS] guards are intact', () => {
    expect(gateAndSynthesisGuardsAreIntact()).toBe(true);
  });
});
