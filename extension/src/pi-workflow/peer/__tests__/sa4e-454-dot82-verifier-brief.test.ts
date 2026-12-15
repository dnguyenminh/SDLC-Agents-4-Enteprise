/**
 * SA4E-454 dot 8.2 Muc 1 (P1, Dogfood #3 tab 018011b5): a Doer that answers
 * only "FINDINGS: 19" (12 chars, ZERO file:line) passed `isVerifiableReply()`
 * on size alone, so the round-2 verifier received the BLIND brief
 * "VERIFY these findings: FINDINGS: 19" ⇒ reported FINDINGS: 0, and round 3
 * burned ANOTHER worker on "no findings provided. FINDINGS: 0".
 *
 * Fix contract (quoteMatchedVerifierSpec):
 *  - doer reply WITHOUT a file:line citation → the brief is rebuilt from the
 *    HOST-VERIFIED findings (verified-findings.json), never the bare body;
 *  - doer reply WITH citations → body used as before;
 *  - a finished verifier (spec.verifier && isVerifiableReply) → undefined
 *    (NO pointless round-3 verifier — even a refuted "FINDINGS: 0");
 *  - a DEAD verifier ([INCOMPLETE SYNTHESIS) → rebuilt from the brief.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { quoteMatchedVerifierSpec } from '../delegation-quote-matched-spec.js';
import { appendVerifiedFinding } from '../verified-findings-store.js';
import { appendWorkerFindingsIndex } from '../../session-host/worker-findings-index.js';
import { scopeFamily } from '../worker-findings-status.js';
import type { WorkerSpec, RoundContext } from '../delegation-types.js';
import type { ParallelWorkerResult } from '../../types.js';

const TITLE = 'dev-agent → src/a';
const FAMILY = scopeFamily(TITLE);

function makeSpec(verifier?: boolean): WorkerSpec {
  return { role: 'dev-agent', scope: 'src/a', title: TITLE, ...(verifier ? { verifier: true } : {}) } as unknown as WorkerSpec;
}

function res(output: string): ParallelWorkerResult {
  return { output } as unknown as ParallelWorkerResult;
}

/** Seed the index row + 2 HOST-VERIFIED findings of worker tab `w1`. */
function seedFindings(ws: string): void {
  appendWorkerFindingsIndex('sess-x', ws, {
    kbId: 1, role: 'dev-agent', scope: TITLE, round: 1, verifier: false,
    chars: 120, createdAt: new Date().toISOString(), workerTabId: 'w1', verifiedCount: 2,
  });
  for (const [file, a, b] of [['src/a/service.ts', 10, 12], ['src/a/util.ts', 40, 44]] as const) {
    appendVerifiedFinding('sess-x', ws, {
      id: 'F-x', file_path: file, start_line: a, end_line: b,
      quoted_code: 'const value = 1;', severity: 'HIGH',
      symptom: 'returns null on empty input row', root_cause: 'missing default branch',
      workerTabId: 'w1', role: 'dev-agent', scope: TITLE, round: 1,
      verifiedAt: new Date().toISOString(),
    });
  }
}

describe('SA4E-454 dot 8.2 Muc 1 — verifier brief never built from a citation-less body', () => {
  let ws = '';
  beforeEach(() => { ws = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-d82-')); });
  afterEach(() => { fs.rmSync(ws, { recursive: true, force: true }); });

  function ctx(): RoundContext {
    return { sessionId: 'sess-x', workspaceRoot: ws, quoteMatchedScopes: new Set([FAMILY]) } as unknown as RoundContext;
  }

  it('doer "FINDINGS: 19" (0 citation) → brief rebuilt from the 2 verified FINDING lines', () => {
    seedFindings(ws);
    const v = quoteMatchedVerifierSpec(makeSpec(), res('FINDINGS: 19'), ctx());
    expect(v).toBeDefined();
    expect(v!.verifier).toBe(true);
    expect(v!.task).toContain('FINDING: src/a/service.ts:10-12');
    expect(v!.task).toContain('FINDING: src/a/util.ts:40-44');
    expect(v!.task).not.toContain('FINDINGS: 19'); // the bare body never travels
  });

  it('doer reply WITH a real citation → the body is still the verifier input', () => {
    seedFindings(ws);
    const body = 'FINDINGS: 1\nFINDING: src/a/other.ts:7 — broken loop — root cause: off-by-one';
    const v = quoteMatchedVerifierSpec(makeSpec(), res(body), ctx());
    expect(v).toBeDefined();
    expect(v!.verifier).toBe(true);
    expect(v!.task).toContain('src/a/other.ts:7');
  });

  it('a FINISHED verifier (even a refuted "FINDINGS: 0") spawns NO round-3 verifier', () => {
    seedFindings(ws);
    expect(quoteMatchedVerifierSpec(makeSpec(true), res('FINDINGS: 0'), ctx())).toBeUndefined();
    const refuted = 'REFUTED F-01 (src/a/service.ts:10) — the branch is handled above';
    expect(quoteMatchedVerifierSpec(makeSpec(true), res(refuted), ctx())).toBeUndefined();
  });

  it('a DEAD verifier ([INCOMPLETE SYNTHESIS) IS rebuilt from the verified findings', () => {
    seedFindings(ws);
    const v = quoteMatchedVerifierSpec(makeSpec(true), res('[INCOMPLETE SYNTHESIS — stream aborted]'), ctx());
    expect(v).toBeDefined();
    expect(v!.task).toContain('FINDING: src/a/service.ts:10-12');
  });

  it('no host-verified finding → NO verifier at all (no blind brief either way)', () => {
    const v = quoteMatchedVerifierSpec(makeSpec(), res('FINDINGS: 19'), ctx());
    expect(v).toBeUndefined();
  });
});
