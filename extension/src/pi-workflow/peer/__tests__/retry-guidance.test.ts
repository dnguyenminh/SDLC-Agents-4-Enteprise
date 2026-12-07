/**
 * SA4E-445 Bug #2 — the coordinator must SEE the failure category AND the
 * retry decision, not a generic "session turn failed": in PeerError.details,
 * in the FAILED summary lines, and in the retry task itself (a doom loop is a
 * worker-side strategy problem — never a role/permission one).
 */
import { describe, it, expect, vi } from 'vitest';
import { makeHarness, metaFor, TAB_A, TAB_B, flushTurn } from '../../../__tests__/peer/helpers.js';
import type { ParallelWorkerResult, SendResult } from '../types.js';
import {
  retryGuidance,
  guidanceForFailure,
  classifyFailure,
  REPETITIVE_TOOL_LOOP_MESSAGE,
} from '../failure-category.js';
import { buildRetrySpec, type DelegationRound, type WorkerSpec } from '../delegation-rounds.js';
import { buildRoundsSummary } from '../delegation-summary.js';

/** The curated PEER_007 message a circuit-breaker trip produces (real shape). */
const PEER_007_LOOP =
  'Peer task rejected by context governance in tab-w: CIRCUIT_BREAKER_REPETITIVE_LOOP — ' +
  'repetitive tool loop (doom loop) — narrow the task scope or change tool strategy before retrying';

describe('retryGuidance — the retry decision per category', () => {
  const categories = [
    'CIRCUIT_BREAKER_REPETITIVE_LOOP',
    'CIRCUIT_BREAKER_EMPTY_SEARCH',
    'CIRCUIT_BREAKER_TOOL_FAILURE',
    'CIRCUIT_BREAKER_TRUNCATION',
    'CONTEXT_OVERFLOW',
    'GOVERNANCE_BUDGET',
    'UNKNOWN',
  ] as const;

  it('is a non-empty, path-free fixed string for every category', () => {
    for (const c of categories) {
      const g = retryGuidance(c);
      expect(g.length).toBeGreaterThan(20);
      expect(g).not.toContain('\\');
      expect(g).not.toMatch(/c:\\/i);
      expect(g).not.toContain('sk-');
    }
  });

  it('tells a doom-loop failure to CHANGE the task, not to stop or repeat', () => {
    const g = retryGuidance('CIRCUIT_BREAKER_REPETITIVE_LOOP');
    expect(g).toContain('RETRY ONLY AFTER CHANGING THE TASK');
    expect(g).toContain('NOT a role or governance problem');
    expect(g).toContain('instead of resending the same task');
  });

  it('guidanceForFailure classifies raw text and stays silent when unknown', () => {
    expect(guidanceForFailure(REPETITIVE_TOOL_LOOP_MESSAGE)).toContain('RETRY ONLY AFTER CHANGING THE TASK');
    expect(guidanceForFailure(PEER_007_LOOP)).toContain('CHANGING THE TASK');
    expect(guidanceForFailure('some random crash')).toBe('');
    expect(guidanceForFailure('')).toBe('');
  });

  // Re-classifying an already-curated message must return the SAME category —
  // otherwise the generic PEER_007 prefix ("…context governance…") wins and a
  // doom loop is re-labelled as a budget problem (Bug #2's wrong inference).
  it('is idempotent on curated messages (category token beats the generic prefix)', () => {
    expect(classifyFailure(PEER_007_LOOP)).toBe('CIRCUIT_BREAKER_REPETITIVE_LOOP');
    expect(classifyFailure('Peer task rejected: CONTEXT_OVERFLOW — context window exceeded')).toBe('CONTEXT_OVERFLOW');
    expect(classifyFailure('rejected by context governance')).toBe('GOVERNANCE_BUDGET');
  });
});

// Integration: the blocking sender receives PEER_007 — its details must carry
// BOTH the category and the retry decision (Bug #2: the UAT coordinator had to
// guess from "session turn failed" and concluded the ROLE was the problem).
describe('failTask — retry guidance reaches the coordinator', () => {
  it('PEER_007 for a doom loop carries details.retryGuidance for that category', async () => {
    const h = makeHarness({
      promptTurn: vi.fn(async () => { throw new Error(`REPETITIVE_TOOL_LOOP: ${'x'.repeat(200)}`); }),
    });
    h.registry.register(TAB_A, metaFor(TAB_A));
    h.registry.register(TAB_B, metaFor(TAB_B));

    const res: SendResult = await h.bus.send(TAB_A, TAB_B, 'review the module', 'blocking', 'agent');
    await flushTurn();

    expect(res.error?.code).toBe('PEER_007');
    expect(res.error?.details?.failureCategory).toBe('CIRCUIT_BREAKER_REPETITIVE_LOOP');
    expect(res.error?.details?.retryGuidance).toBe(retryGuidance('CIRCUIT_BREAKER_REPETITIVE_LOOP'));
    // The message itself also carries the category (visible without details).
    expect(res.error?.message).toContain('CIRCUIT_BREAKER_REPETITIVE_LOOP');
  });
});

describe('DEAD summary lines carry the retry guidance', () => {
  const spec: WorkerSpec = { role: 'dev-agent', task: 'review backend/src', title: 'dev-agent → backend/src' };
  const rejected = (error: string): ParallelWorkerResult => ({
    workerId: 'tab-w', role: 'dev-agent', title: spec.title, status: 'rejected', output: '', error,
  });

  it('rounds summary shows DEAD + category + the ↳ guidance line', () => {
    const rounds: DelegationRound[] = [{ round: 1, specs: [spec], results: [rejected(PEER_007_LOOP)] }];
    const summary = buildRoundsSummary(rounds, '');
    // SA4E-445 fix #7: a dead agent is recreated once — the line says DEAD.
    expect(summary).toContain('- dev-agent → backend/src — DEAD (attempt 1):');
    expect(summary).toContain('CIRCUIT_BREAKER_REPETITIVE_LOOP');
    expect(summary).toContain('↳ RETRY ONLY AFTER CHANGING THE TASK');
  });

  it('an unclassified failure stays a plain DEAD line (no invented advice)', () => {
    const rounds: DelegationRound[] = [{ round: 1, specs: [spec], results: [rejected('worker vanished')] }];
    expect(buildRoundsSummary(rounds, '')).toContain('DEAD (attempt 1): worker vanished');
    expect(buildRoundsSummary(rounds, '')).not.toContain('↳');
  });

  it('a STILL-RUNNING worker is reported as running, not as a failure', () => {
    const running: ParallelWorkerResult = {
      workerId: 'tab-w', role: 'dev-agent', title: spec.title, status: 'running',
      output: '', taskId: 't-1',
    };
    const rounds: DelegationRound[] = [{ round: 1, specs: [spec], results: [running] }];
    const summary = buildRoundsSummary(rounds, '');
    expect(summary).toContain('STILL RUNNING (task t-1)');
    expect(summary).not.toContain('DEAD');
    expect(summary).not.toContain('FAILED');
  });
});

describe('buildRetrySpec — a circuit-breaker retry must CHANGE strategy', () => {
  const spec: WorkerSpec = { role: 'dev-agent', task: 'Use read_code_block for every file.', title: 'dev-agent → backend/src' };

  it('attaches CHANGED STRATEGY REQUIRED + the category to the retry task', () => {
    const retry = buildRetrySpec(spec, PEER_007_LOOP);
    expect(retry.task).toContain('PREVIOUS ATTEMPT FAILED:');
    expect(retry.task).toContain('CHANGED STRATEGY REQUIRED (CIRCUIT_BREAKER_REPETITIVE_LOOP)');
    expect(retry.task).toContain('do NOT repeat the previous tool sequence');
    expect(retry.title).toBe('dev-agent → backend/src (retry)');
  });

  it('keeps the plain "fix the root cause" instruction for ordinary failures', () => {
    const retry = buildRetrySpec(spec, 'boom');
    expect(retry.task).toContain('PREVIOUS ATTEMPT FAILED: boom');
    expect(retry.task).toContain('Fix the root cause of that failure and COMPLETE the task.');
    expect(retry.task).not.toContain('CHANGED STRATEGY REQUIRED');
  });
});
