/**
 * SA4E-445 r23 — the G4 root causes (regression).
 *
 * LIVE EVIDENCE (r23, coordinator `669c4ab1-b666-4522-bb4f-62348e67e1bb`):
 * G4 = 69 % (11/16 clean). The 5 DIRTY rows had exactly THREE root causes:
 *
 *   1. tab `1a3227ee` — "nhãn ngược: FINDINGS: 0 bị gắn UNVERIFIED".
 *      The worker shipped a VALID 11.843-char report that ended with
 *      `FINDINGS: 0`, but the text ALSO carried a literal `</think>` line
 *      (the thinking is OFF for the workers, the model still emits the tag).
 *      `isRawThinkingText` classified it as a raw monologue ⇒ the host
 *      replaced it with `[INCOMPLETE SYNTHESIS …]` ⇒ the row was labelled
 *      UNVERIFIED with `declared = 0`.
 *
 *   2. tabs `47386fe1` (stop = length) and `0371e03a` (the turn was aborted
 *      by the 70 % headroom brake after SIX whole-file reads) — the verifier
 *      brief carried the whole prose of the reviewer's report and told the
 *      model to "read the cited lines" without bounding the OUTPUT ⇒ the
 *      16K worker burned its budget and the report was LOST.
 *
 *   3. tabs `6a9cc988` / `363df108` — "sinh nhầm Verifier cho [INCOMPLETE
 *      SYNTHESIS]": the quote-matched path bypassed the dead-report guard and
 *      built the round-3 brief from the DEAD body of the round-2 verifier.
 *
 * The scorecard itself is FROZEN (`scripts/scorecard/**` is never touched) —
 * these tests pin the HOST behaviour that makes those rows clean.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { isRawThinkingText } from '../peer/worker-verified-report.js';
import { needsVerifiedReport } from '../peer/worker-work-loop-k1-fallback.js';
import { capVerifierFindings, buildVerifierSpec } from '../peer/delegation-verifier-spec.js';
import { nextSpecFor } from '../peer/delegation-next-spec.js';
import type { WorkerSpec } from '../peer/delegation-types.js';
import type { ParallelWorkerResult } from '../peer/types.js';

const tmpDirs: string[] = [];

/** A temp workspace that holds the session artifacts of the coordinator. */
function makeWorkspace(sessionId: string, index: unknown, findings: unknown): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-r23-'));
  tmpDirs.push(root);
  const dir = path.join(root, '.code-intel', 'sessions', sessionId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'worker-findings-index.json'), JSON.stringify(index, null, 2), 'utf8');
  fs.writeFileSync(path.join(dir, 'verified-findings.json'), JSON.stringify(findings, null, 2), 'utf8');
  return root;
}

afterEach(() => {
  while (tmpDirs.length) {
    const dir = tmpDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('SA4E-445 r23 — fix #1: the REPORT PROTOCOL beats the think-tag heuristic', () => {
  it('a report with a stray </think> and the FINDINGS: 0 sentinel is NOT a monologue', () => {
    // The LIVE shape of tab 1a3227ee (11.843 chars, ended with "FINDINGS: 0",
    // carried one literal "</think>" line in the middle).
    const report = [
      'I now have all the information I need. Let me analyze each finding carefully.',
      '',
      '**Key facts from the real source:** the `.boolean` getter returns false for Null.',
      '',
      '</think>',
      '',
      'All three findings are REFUTED. None verified.',
      '',
      'FINDINGS: 0',
    ].join('\n');
    expect(isRawThinkingText(report)).toBe(false);
    // ⇒ the host KEEPS the report (no [INCOMPLETE SYNTHESIS], no UNVERIFIED label).
    expect(needsVerifiedReport(report)).toBe(false);
  });

  it('a raw monologue (think-tag, no protocol) is STILL rejected', () => {
    const monologue = '<think>the model is reasoning…</think>\nand then it rambles for pages';
    expect(isRawThinkingText(monologue)).toBe(true);
    expect(needsVerifiedReport(monologue)).toBe(true);
  });

  it('an empty report is still a dead report', () => {
    expect(isRawThinkingText('')).toBe(true);
  });
});

describe('SA4E-445 r23 — fix #2: the verifier brief bounds the reads AND the output', () => {
  it('the brief keeps ONLY the cited lines (the prose is what burned the context)', () => {
    const review = [
      'Here is my long analysis of the whole module, it rambles for a very long time …',
      'backend/src/modules/pega/expression/ExprOperators.ts:43-46 — relational operators throw — root cause: no type guard',
      'and here is more prose without any citation at all …',
      'FINDINGS: 1',
    ].join('\n');
    const capped = capVerifierFindings(review);
    expect(capped).toContain('ExprOperators.ts:43-46');
    expect(capped).not.toContain('rambles for a very long time');
    expect(capped.length).toBeLessThan(review.length);
  });

  it('the brief forbids whole-file reads and bounds the report length', () => {
    const spec = buildVerifierSpec(
      { role: 'dev-agent', title: 'dev-agent → backend/src', attempt: 1 },
      'backend/src/a.ts:42 — the defect — the root cause',
    );
    expect(spec.task).toContain('READ ONLY the cited lines');
    expect(spec.task).toContain('Do NOT read whole files');
    expect(spec.task).toContain('at most 10 lines');
    expect(spec.task).toContain('ONE line per finding');
    expect(spec.task).toContain('FINDINGS: <n>');
  });
});

describe('SA4E-445 r23 — fix #3: a DEAD body never becomes a verifier brief', () => {
  const SCOPE = 'dev-agent → backend/src/modules/pega/expression#files=a.ts,b.ts';

  function specOf(title: string): WorkerSpec {
    return { role: 'dev-agent', title, scope: SCOPE, attempt: 1 };
  }

  function resultOf(output: string): ParallelWorkerResult {
    return {
      workerId: 'w1', role: 'dev-agent', title: SCOPE, status: 'fulfilled' as const,
      output, evidenceIds: [],
    };
  }

  const DEAD_BODY = '[INCOMPLETE SYNTHESIS — worker stopped before concluding; NOT verified clean]\nFILES READ (verified on disk): a.ts (lines 1-92/92) (1 files)';

  /** The findings index of the round-1 reviewer (one quote-matched finding). */
  const INDEX_WITH_FINDING = {
    entries: [{
      kbId: 1, role: 'dev-agent', scope: SCOPE, round: 1, verifier: false,
      chars: 10, createdAt: '2026-12-11T20:00:00.000Z', workerTabId: 'tab-r1', verifiedCount: 1,
    }],
  };

  /** The host-verified finding of the round-1 reviewer. */
  const VERIFIED_FINDING = {
    findings: [{
      id: 'F-01', workerTabId: 'tab-r1', role: 'dev-agent', scope: SCOPE, round: 1,
      verifiedAt: '2026-12-11T20:00:00.000Z', file_path: 'backend/src/modules/pega/expression/a.ts',
      start_line: 43, end_line: 46, quoted_code: 'const x = 1;', severity: 'HIGH',
      symptom: 'the relational operator throws on a text operand', root_cause: 'there is no type guard',
    }],
  };

  it('the brief is rebuilt from the HOST-VERIFIED findings (no marker)', () => {
    const sessionId = 'coord-r23';
    const root = makeWorkspace(sessionId, INDEX_WITH_FINDING, VERIFIED_FINDING);
    const next = nextSpecFor(specOf(`${SCOPE} (verify)`), resultOf(DEAD_BODY), 2, {
      quoteMatchedScopes: new Set([SCOPE]), workspaceRoot: root, sessionId,
    });
    expect(next).toBeDefined();
    expect(next!.verifier).toBe(true);
    expect(next!.task).not.toContain('[INCOMPLETE SYNTHESIS');
    expect(next!.task).toContain('FINDING: backend/src/modules/pega/expression/a.ts:43-46');
  });

  it('NO verifier at all when the family has no host-verified finding', () => {
    const sessionId = 'coord-r23-empty';
    const root = makeWorkspace(sessionId, { entries: [] }, { findings: [] });
    const next = nextSpecFor(specOf(`${SCOPE} (verify)`), resultOf(DEAD_BODY), 2, {
      quoteMatchedScopes: new Set([SCOPE]), workspaceRoot: root, sessionId,
    });
    expect(next).toBeUndefined();
  });

  it('a LIVE body still produces the verifier (the guard is not a blanket block)', () => {
    const next = nextSpecFor(specOf(`${SCOPE} (verify)`), resultOf('backend/src/a.ts:42 — the defect — the cause'), 2, {
      quoteMatchedScopes: new Set([SCOPE]),
    });
    expect(next).toBeDefined();
    expect(next!.verifier).toBe(true);
  });
});
