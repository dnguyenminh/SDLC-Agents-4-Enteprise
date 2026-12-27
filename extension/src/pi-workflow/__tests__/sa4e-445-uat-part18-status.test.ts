/**
 * SA4E-445 PHẦN 18 (lane 0A-b) — the STATUS + ROUND-POLICY regression suite.
 * Every test pins the BEHAVIOUR:
 *   JJ32 — "the quote matched the disk" is NOT "the claim is verified": a
 *          quote-matched scope is QUOTE-MATCHED and the round policy must send
 *          it to a VERIFIER round even when the reply text was lost/empty
 *          (SA4E-454 dot 8.2: the brief = the HOST-VERIFIED findings);
 *   JJ33 — the verifier VERDICT lives in the verifier's OWN declared count
 *          (clean + declared 0 = REFUTED, clean + declared >= 1 = VERIFIED,
 *          a dirty verifier never decides);
 *   R1  — the labels come from the REAL disk index (never `GAP — GAP —`).
 */
import { describe, it, expect } from 'vitest';
import { scopeStatus, scopeFamily } from '../peer/worker-findings-status.js';
import { nextRoundSpecs } from '../peer/delegation-round-policy.js';
import { quoteMatchedScopeSet } from '../peer/delegation-quote-matched.js';
import { formatFindingsIndex } from '../peer/worker-findings-kb-format.js';
import { appendWorkerFindingsIndex, readWorkerFindingsIndex } from '../session-host/worker-findings-index.js';
import { applyVerifiedFindings } from '../peer/worker-work-loop-finalize.js';
import { appendVerifiedFinding } from '../peer/verified-findings-store.js';
import { makeWorkspace } from './helpers/sa4e-445-z-fixtures.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';
import type { DelegationRound, RoundContext, WorkerSpec } from '../peer/delegation-types.js';
import type { WorkerLoopState } from '../peer/worker-work-loop-types.js';
import type { VerifiedFindingRecord } from '../peer/models/structured-finding.js';

/** One index row of the `qa-agent → e2e/src` review family. */
function row(over: Partial<WorkerFindingIndexEntry> = {}): WorkerFindingIndexEntry {
  return {
    kbId: 501, role: 'qa-agent', scope: 'qa-agent → e2e/src', round: 1,
    verifier: false, chars: 800, createdAt: '2026-12-02T00:00:00.000Z',
    declaredCount: 1, verifiedCount: 0, ...over,
  };
}

/** A clean verifier row of the same family (the `(verify)` scope suffix). */
function verifierRow(over: Partial<WorkerFindingIndexEntry> = {}): WorkerFindingIndexEntry {
  return row({ kbId: 502, round: 2, verifier: true, scope: 'qa-agent → e2e/src (verify)', ...over });
}

/** The review round whose worker FULFILLED but whose reply text was LOST. */
function lostReplyRound(): DelegationRound {
  const spec: WorkerSpec = {
    role: 'qa-agent', title: 'qa-agent → e2e/src', scope: 'e2e/src', task: 'review e2e/src', attempt: 1,
  };
  return {
    round: 1, specs: [spec],
    results: [{ workerId: 'w1', role: 'qa-agent', title: spec.title, status: 'fulfilled', output: '' }],
  };
}

/**
 * SA4E-454 dot 8.2 Muc 1: the verifier brief of a lost reply is built from the
 * HOST-VERIFIED findings (never from the lost/empty body) — seed one.
 */
function seedVerified(ws: string): void {
  appendWorkerFindingsIndex('sess-jj32', ws, row({ workerTabId: 'w1', verifiedCount: 1 }));
  appendVerifiedFinding('sess-jj32', ws, {
    id: 'F-01', file_path: 'e2e/src/a.ts', start_line: 3, end_line: 4,
    quoted_code: 'const ok = true;', severity: 'HIGH',
    symptom: 'the wait loop re-answers after the deadline',
    root_cause: 'missing early return', workerTabId: 'w1',
    role: 'qa-agent', scope: 'qa-agent → e2e/src', round: 1,
    verifiedAt: '2026-12-02T00:00:00.000Z',
  });
}

// ── JJ32 — the SIX-state label ───────────────────────────────────────────────

describe('SA4E-445 PHẦN 18 (JJ32) — QUOTE-MATCHED is its own state', () => {
  it('verifiedCount=1 with NO verifier row ⇒ QUOTE-MATCHED (not VERIFIED, not GAP)', () => {
    const review = row({ verifiedCount: 1 });
    expect(scopeStatus(review, [review])).toBe('QUOTE-MATCHED');
    expect(scopeStatus(review, [review])).not.toBe('VERIFIED');
    expect(scopeStatus(review, [review])).not.toBe('GAP');
  });
});

// ── JJ32 — the round policy: a quote-matched scope MUST reach a verifier ────

describe('SA4E-445 PHẦN 18 (JJ32) — a quote-matched scope goes to the VERIFIER', () => {
  it('spawns a VERIFIER spec even when the reply text was lost/empty', () => {
    // The set is keyed by the TITLE family — the format the findings index
    // stores (`meta.scope = res.title`), NOT the raw ownership dir.
    // SA4E-454 dot 8.2 Muc 1: the brief comes from the HOST-VERIFIED findings
    // (the lost body is NEVER the input) — seed the workspace store.
    const ws = makeWorkspace('sa4e-445-jj32-');
    seedVerified(ws);
    const ctx: RoundContext = {
      quoteMatchedScopes: new Set([scopeFamily('qa-agent → e2e/src')]),
      sessionId: 'sess-jj32', workspaceRoot: ws,
    };
    const next = nextRoundSpecs(lostReplyRound(), ctx);
    expect(next).toHaveLength(1);
    expect(next[0]!.verifier).toBe(true);
    expect(next[0]!.title).toContain('(verify)');
    expect(next[0]!.title).not.toContain('(retry)');
    expect(next[0]!.task).toContain('FINDING: e2e/src/a.ts:3-4');
  });

  it('the SAME lost reply without the quote-match fact is a gap RETRY (discriminator)', () => {
    const next = nextRoundSpecs(lostReplyRound(), {});
    expect(next[0]!.verifier).toBeUndefined();
    expect(next[0]!.title).toContain('(retry)');
    expect(next[0]!.title).not.toContain('(verify)');
  });
});

// ── JJ33 — the verdict lives in the verifier's OWN declared count ────────────

describe('SA4E-445 PHẦN 18 (JJ33) — the verifier verdict rules', () => {
  it('a CLEAN verifier that declared 0 REFUTED the earlier claims', () => {
    const review = row({ declaredCount: 1 });
    const verdict = verifierRow({ declaredCount: 0 });
    expect(scopeStatus(review, [review, verdict])).toBe('REFUTED');
    expect(scopeStatus(verdict, [review, verdict])).toBe('REFUTED');
  });

  it('a CLEAN verifier that declared >= 1 VERIFIED the scope', () => {
    const review = row({ declaredCount: 1 });
    const verdict = verifierRow({ declaredCount: 2 });
    expect(scopeStatus(review, [review, verdict])).toBe('VERIFIED');
  });

  it('a DIRTY verifier (kbId null / error) never decides — the scope stays UNVERIFIED', () => {
    const review = row({ declaredCount: 1 });
    expect(scopeStatus(review, [review, verifierRow({ kbId: null, declaredCount: 2 })])).toBe('UNVERIFIED');
    expect(scopeStatus(review, [review, verifierRow({ error: 'verifier crashed', declaredCount: 2 })])).toBe('UNVERIFIED');
  });
});

// ── R2 — the Z3 report wins for a report-less text ──────────────────────────

/** One host-verified finding seeded on disk for the R2 tests. */
function recordOf(): VerifiedFindingRecord {
  return {
    id: 'F-01', workerTabId: 'w1', role: 'qa-agent', scope: 'src', round: 1,
    file_path: 'src/a.ts', start_line: 1, end_line: 2, quoted_code: 'const a = 1;',
    severity: 'LOW', symptom: 'the symbol is hard-coded', root_cause: 'the value never changes',
    verifiedAt: new Date().toISOString(),
  };
}

/** A minimal worker-loop state carrying ONE final text. */
function loopState(text: string): WorkerLoopState {
  return { result: { text }, totalTools: 1, idle: 0, checkpoints: 0, startedAt: Date.now() };
}

describe('SA4E-445 PHẦN 18 (R2) — applyVerifiedFindings on a report-less text', () => {
  it('an INTENT-ONLY text is replaced by the host-verified report', () => {
    const ws = makeWorkspace('sa4e-445-p18-r2-');
    appendVerifiedFinding('coord-r2', ws, recordOf());
    const state = loopState("I'll start by reading the files in the assigned scope.");
    const replaced = applyVerifiedFindings(state, { parentTabId: 'coord-r2', workspaceRoot: ws });
    expect(replaced).toBe(true);
    expect(state.result.text).toContain('Quote-matched findings (pending verifier):');
    expect(state.result.text).toContain('FINDINGS: 1');
  });

  it('prose WITHOUT the FINDINGS sentinel is replaced too', () => {
    const ws = makeWorkspace('sa4e-445-p18-r2b');
    appendVerifiedFinding('coord-r2b', ws, recordOf());
    const state = loopState('The module follows the existing patterns and the handlers are wired to the repository layer.');
    const replaced = applyVerifiedFindings(state, { parentTabId: 'coord-r2b', workspaceRoot: ws });
    expect(replaced).toBe(true);
    expect(state.result.text).toContain('FINDINGS: 1');
  });

  it('a REAL report (citation + sentinel) is KEPT — never replaced', () => {
    const ws = makeWorkspace('sa4e-445-p18-r2c');
    appendVerifiedFinding('coord-r2c', ws, recordOf());
    const report = 'src/a.ts:1 — crash\nFINDINGS: 0';
    const state = loopState(report);
    expect(applyVerifiedFindings(state, { parentTabId: 'coord-r2c', workspaceRoot: ws })).toBe(false);
    expect(state.result.text).toBe(report);
  });
});

// ── R1 — the labels come from the REAL disk index ────────────────────────────

describe('SA4E-445 PHẦN 18 (R1) — the disk index drives the labels', () => {
  it('a scope whose quote matched the disk is QUOTE-MATCHED, never GAP', () => {
    const ws = makeWorkspace('sa4e-445-p18-status-');
    appendWorkerFindingsIndex('coord-r1', ws, row({ verifiedCount: 1 }));
    const index = readWorkerFindingsIndex('coord-r1', ws);
    expect(index).toHaveLength(1);
    expect(scopeStatus(index[0]!, index)).not.toBe('GAP');
    expect(scopeStatus(index[0]!, index)).toBe('QUOTE-MATCHED');
    // The JJ32 blocking bridge: the family key lands in the round-policy set.
    expect([...quoteMatchedScopeSet('coord-r1', ws)]).toEqual(['qa-agent → e2e/src']);
  });

  it('the rendered row never duplicates the GAP prefix (no `GAP — GAP —`)', () => {
    const gapRow = row({ kbId: 503, declaredCount: 0, error: 'GAP — worker reply contains no structured finding' });
    const out = formatFindingsIndex([gapRow], () => 'GAP');
    expect(out).not.toContain('GAP — GAP');
    expect(out).toContain('STATUS: GAP — worker reply contains no structured finding');
  });
});
