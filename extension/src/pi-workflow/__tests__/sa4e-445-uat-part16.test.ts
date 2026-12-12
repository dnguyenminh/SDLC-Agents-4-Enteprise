/**
 * SA4E-445 PHẦN 16 — the discriminating tests of the UAT quality fixes
 * `II1..II5` (UAT 2026-12-01, coordinator `ae31f9bc`).
 *
 * Every test here FAILS on the pre-fix code — that is the point: they pin the
 * behaviour, not the implementation.
 *   `II2` — the thinking fallback keeps the CONCLUSION (the tail), announces
 *           the cut, and the FORCED report turn is no longer killed by the
 *           thinking cap (an abort always ends the turn with `textLen = 0`).
 *   `II3` — the scope table is COPIED from the findings index (declared
 *           count + STATUS), never re-derived from the worker prose.
 *   `II4` — a scope whose verify round never ran is `UNVERIFIED`, NOT a gap.
 *   `II5` — the QA-agent knows the Screenplay semantics (Task = action,
 *           Question = assertion), so it stops reporting "vacuous" findings.
 * (`II1` — the cost-ledger aggregate — is pinned in economizer/__tests__.)
 */
import { describe, it, expect, vi } from 'vitest';
import {
  MAX_THINKING_FALLBACK_CHARS, sanitizeThinkingFallback, UNSTRUCTURED_THINKING_HEADER,
} from '../peer/worker-thinking-fallback.js';
import { runSynthesisTurn } from '../peer/worker-synthesis-turn.js';
import {
  WORKER_FORCED_THINKING_CHARS, WORKER_SYNTHESIS_MAX_THINKING_CHARS,
} from '../peer/worker-thinking-cap.js';
import { buildRoundsSummary } from '../peer/delegation-summary.js';
import { scopeFamily, scopeStatus } from '../peer/worker-findings-status.js';
import { gapRound } from '../peer/delegation-round-policy.js';
import { declaredFindingsCount } from '../peer/worker-report-protocol.js';
import {
  WORKER_FINDINGS_VERIFY_DIRECTIVE, WORKER_SCOPE_TABLE_CONTRACT,
} from '../peer/findings-directive.js';
import { ROLE_GUIDANCE } from '../peer/role-guidance-data.js';
import { buildRoleGuidanceBlock } from '../peer/role-guidance.js';
import type { WorkerFinalResult, WorkerLoopState } from '../peer/worker-work-loop-types.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';

/** The minimal worker-loop state (the synthesis turn merges into it). */
function loopState(over: Partial<WorkerLoopState> = {}): WorkerLoopState {
  return {
    result: { text: '', toolCalls: [] },
    totalTools: 0, checkpoints: 0, startedAt: Date.now(), usedTokens: 0, ...over,
  } as WorkerLoopState;
}

/** A thinking block whose CONCLUSION lives at the very end (the UAT shape). */
function thinkingWithConclusion(): string {
  const head = Array.from({ length: 900 }, (_, i) => `reasoning step ${i} `).join('');
  return `${head}Confirmed vacuous (from what I read):\n- OpenEditor.ts has no assertion`;
}

describe('SA4E-445 PHẦN 16 (`II2`) — the thinking fallback keeps the CONCLUSION', () => {
  it('keeps the TAIL (the verdict) and announces the cut', () => {
    const out = sanitizeThinkingFallback(thinkingWithConclusion());
    expect(out.startsWith(UNSTRUCTURED_THINKING_HEADER)).toBe(true);
    expect(out).toContain('Confirmed vacuous (from what I read):');
    expect(out).toContain('- OpenEditor.ts has no assertion');
    expect(out).not.toContain('reasoning step 0 ');
    expect(out).toMatch(/\[cut: kept the last 12000 of \d+ chars/);
  });

  it('the cap is wide enough for the whole salvaged analysis of the UAT worker', () => {
    expect(MAX_THINKING_FALLBACK_CHARS).toBe(12000);
    // The UAT synthesis turn: 2.402 thinking chars — the whole block now fits.
    expect(sanitizeThinkingFallback('x'.repeat(2402))).not.toContain('[cut:');
  });

  it('the FORCED report turn is NOT killed by the thinking cap', async () => {
    const abort = vi.fn(async () => undefined);
    let turn = 0;
    const host = {
      promptTurn: vi.fn(async (_text: string, _o?: unknown, _e?: unknown, onThinking?: (t: string) => void) => {
        turn += 1;
        if (turn === 1) {
          onThinking?.('z'.repeat(WORKER_SYNTHESIS_MAX_THINKING_CHARS + 100));
          return { text: '', toolCalls: [], stopReason: 'aborted' } as WorkerFinalResult;
        }
        // The forced turn thinks past its cap AND still writes the report.
        onThinking?.('y'.repeat(WORKER_FORCED_THINKING_CHARS + 100));
        return { text: 'backend/src/a.ts:1 — crash — null deref\nFINDINGS: 1', toolCalls: [] } as WorkerFinalResult;
      }),
      abort,
    };
    const state = loopState();
    const forced = await runSynthesisTurn(host, state, { turnOrigin: 'peer' });
    expect(forced).toBe(true);
    expect(abort).toHaveBeenCalledTimes(1); // ONLY the synthesis turn was cut
    expect(state.result.text).toContain('FINDINGS: 1');
  });
});

const REVIEW_ROW: WorkerFindingIndexEntry = {
  kbId: 501, role: 'qa-agent', scope: 'qa-agent → e2e/src/screenplay/tasks', round: 1,
  verifier: false, chars: 2456, createdAt: '2026-12-01T00:00:00.000Z', declaredCount: 2, verifiedCount: 0,
};

describe('SA4E-445 PHẦN 16 (`II3`) — the scope table is COPIED from the index', () => {
  it('the declared count comes from the FINDINGS sentinel (language independent)', () => {
    expect(declaredFindingsCount('backend/src/a.ts:1 — crash\nFINDINGS: 3')).toBe(3);
    expect(declaredFindingsCount('FINDINGS: 0')).toBe(0);
    expect(declaredFindingsCount('no sentinel here')).toBeNull();
  });

  it('a scope with findings and NO verify round is UNVERIFIED — never a gap', () => {
    expect(scopeStatus(REVIEW_ROW, [REVIEW_ROW])).toBe('UNVERIFIED');
  });

  it('a scope whose verify round ran is VERIFIED', () => {
    const verdict: WorkerFindingIndexEntry = {
      ...REVIEW_ROW, kbId: 502, scope: `${REVIEW_ROW.scope} (verify)`, round: 2, verifier: true,
    };
    expect(scopeStatus(REVIEW_ROW, [REVIEW_ROW, verdict])).toBe('VERIFIED');
  });

  it('the summary line carries scope | declared | STATUS | verified', () => {
    const spec = {
      role: 'qa-agent', title: REVIEW_ROW.scope, scope: 'e2e/src/screenplay/tasks', task: 'review',
    };
    const round = {
      round: 1,
      specs: [spec],
      results: [{
        workerId: 'w1', role: 'qa-agent', title: spec.title, status: 'fulfilled' as const,
        output: 'backend/src/a.ts:1 — crash\nFINDINGS: 2',
      }],
    };
    const summary = buildRoundsSummary([round], 'DIRECTIVE', [REVIEW_ROW]);
    expect(summary).toContain('declared:2');
    expect(summary).toContain('STATUS: UNVERIFIED');
    expect(summary).toContain('qa-agent → e2e/src/screenplay/tasks');
    expect(summary).toContain(WORKER_SCOPE_TABLE_CONTRACT);
  });

  it('the DIRECTIVE itself carries the scope-table contract (within its 1200 pin)', () => {
    // PHẦN 16 "Sửa 4": the contract lives in the directive — the prose was cut
    // elsewhere to pay for it, the budget is NOT relaxed.
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE.length).toBeLessThanOrEqual(1200);
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain('SCOPE TABLE');
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain('COPY the ROUND scope lines');
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain('NEVER re-describe a finding');
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain('UNVERIFIED ≠ gap candidate');
  });

  it('the scope FAMILY ignores the retry/recreate/verify suffixes', () => {
    const family = 'qa-agent → e2e/src/screenplay/tasks';
    const retried = { ...REVIEW_ROW, scope: `${family} (retry)` };
    const verified = { ...REVIEW_ROW, scope: `${family} (retry) (verify)`, verifier: true };
    expect(scopeFamily(retried.scope)).toBe(family);
    expect(scopeFamily(verified.scope)).toBe(family);
    expect(scopeStatus(retried, [retried, verified])).toBe('VERIFIED');
  });
});

describe('SA4E-445 PHẦN 16 (`II4`) — a scope that was never verified is UNVERIFIED', () => {
  const verifierSpec = {
    role: 'sa-agent', title: 'sa-agent → backend/src/modules/harness-schema (retry) (verify)',
    scope: 'backend/src/modules/harness-schema (verify)', task: 'verify', verifier: true,
  };

  it('a skipped VERIFIER is not a GAP (the findings exist, nobody checked them)', () => {
    const round = gapRound(3, [verifierSpec], 'delegation budget exhausted');
    expect(round.results[0]!.error).toContain('UNVERIFIED');
    expect(round.results[0]!.error).not.toContain('GAP —');
    const summary = buildRoundsSummary([round], 'DIRECTIVE', []);
    expect(summary).toContain('UNVERIFIED');
    expect(summary).not.toContain('(verify) — GAP');
  });

  it('a skipped REVIEW scope is still a GAP (it was never reviewed)', () => {
    const spec = { role: 'qa-agent', title: 'qa-agent → e2e/src', scope: 'e2e/src', task: 'review' };
    const round = gapRound(3, [spec], 'delegation budget exhausted');
    expect(round.results[0]!.error).toContain('GAP —');
  });
});

describe('SA4E-445 PHẦN 16 (`II5`) — the QA Screenplay rule', () => {
  it('a Task is the ACTION and the Question is the ASSERTION (never a "vacuous" finding)', () => {
    const rule = ROLE_GUIDANCE['qa-agent']!.validFinding;
    expect(rule).toMatch(/Task is the ACTION/);
    expect(rule).toMatch(/Question is the ASSERTION/);
    expect(rule).toMatch(/CORRECT design/);
    const block = buildRoleGuidanceBlock('qa-agent');
    expect(block).toContain('Task is the ACTION');
    expect(block.length).toBeLessThanOrEqual(950);
  });
});
