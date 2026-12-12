/**
 * SA4E-445 — the Pre-UAT Gate: round 3, part 2 — the cut-off recovery + the
 * gate criteria (run `preuat-qwen16k`).
 *
 * LIVE EVIDENCE (the REAL artifacts of the E2E run `preuat-qwen16k`, 2026-12-06,
 * model `qwen-text` — NOT a theory):
 *   1. the coordinator transcript ends with `stop=length` and **0 visible
 *      text** (8.811 REASONING chars) ⇒ `extractSessionPromptError` raised
 *      `PI_OUTPUT_TRUNCATED_EMPTY` INSIDE the pump ⇒ the error aborted the turn
 *      BEFORE the delivery path ⇒ the deterministic report (P0-A) was NEVER
 *      delivered ⇒ the user got NO report (`G1=0`, `I3=VIOLATED`);
 *   2. the delivered artifact said `source: "coordinator-report"` while the
 *      turn produced **0 visible text** ⇒ the gate must FAIL LOUD (`G1B`).
 *
 * THE FIXES THIS SUITE PINS
 *   P0-D — the `PI_OUTPUT_TRUNCATED_EMPTY` error (the model was cut off before
 *          ANY visible text) must NOT preempt the delivery: the deterministic
 *          report answers when there is one, the error stays loud otherwise;
 *   G1B  — the gate must also FAIL when the delivered `coordinator-report` came
 *          from a turn with 0 visible text (any stop reason).
 *
 * MUTATION PROOF: revert each rule ⇒ the matching test FAILS.
 */
import { describe, expect, it } from 'vitest';
import { recoverTruncatedEmptyTurn } from '../session-host/turn-truncated-empty-recovery.js';
import { readDeliveredReport } from '../session-host/delivered-report-store.js';
import { deliveryCriteria } from '../../../../scripts/uat/live-e2e-gate-criteria.mjs';
import {
  workspaceWithFindings, workspaceWithoutFindings,
} from './helpers/sa4e-445-uat-fp3-fixtures.js';

/** The error the pump raises when the model was cut off before any text. */
const truncatedEmpty = new Error(
  'PI_OUTPUT_TRUNCATED_EMPTY: Model output was cut off at token limit (stopReason=length) before producing any response.',
);

/** The turn state the recovery reads (workspace root + tab id). */
function turnState(root: string, tabId: string) {
  return { workspaceRoot: root, tabId, getFile: () => undefined } as never;
}

describe('SA4E-445 — round 3: the cut-off error must not preempt the delivery', () => {
  it('delivers the deterministic report and persists it', async () => {
    const tabId = 'tab-cut-off';
    const root = workspaceWithFindings(tabId);
    const recovered = await recoverTruncatedEmptyTurn(truncatedEmpty, turnState(root, tabId), { turnOrigin: 'user' });
    expect(recovered).toBeDefined();
    expect(recovered!.text.trim().length).toBeGreaterThan(40);
    expect(recovered!.text).not.toContain('Let me understand the situation');
    expect(readDeliveredReport(root, tabId)?.source).toBe('fallback-coordinator-report');
  });

  it('keeps the error LOUD when there is nothing to report', async () => {
    const tabId = 'tab-cut-off-empty';
    const root = workspaceWithoutFindings(tabId);
    expect(await recoverTruncatedEmptyTurn(truncatedEmpty, turnState(root, tabId), { turnOrigin: 'user' })).toBeUndefined();
  });

  it('never recovers a PEER turn (a worker fails loud)', async () => {
    const tabId = 'tab-cut-off-peer';
    const root = workspaceWithFindings(tabId);
    expect(await recoverTruncatedEmptyTurn(truncatedEmpty, turnState(root, tabId), { turnOrigin: 'peer' })).toBeUndefined();
  });

  it('never recovers another error (the fail-loud contract stays)', async () => {
    const tabId = 'tab-other-error';
    const root = workspaceWithFindings(tabId);
    expect(await recoverTruncatedEmptyTurn(new Error('HTTP 400'), turnState(root, tabId), { turnOrigin: 'user' })).toBeUndefined();
  });
});

describe('SA4E-445 — round 3: the gate must FAIL LOUD on a report with NO visible text', () => {
  const base = {
    metrics: { G1: { m: 100 }, G4: { m: 100 } },
    invariants: { I1: { status: 'OK' }, I2: { status: 'OK' }, I3: { status: 'OK' } },
    hardViolations: 0,
    session: {
      coordinatorJsonl: 'c.jsonl',
      deliveredReport: { source: 'coordinator-report' },
      coordinator: { lastStop: 'length', lastTextChars: 0 },
    },
  };

  it('FAILS the G1B criterion when the turn produced 0 visible text', () => {
    const g1b = deliveryCriteria(base).find((c) => c.id === 'G1B');
    expect(g1b).toBeDefined();
    expect(g1b!.pass).toBe(false);
  });

  it('FAILS the G1B criterion for an ABORTED turn with 0 visible text', () => {
    const aborted = {
      ...base,
      session: { ...base.session, coordinator: { lastStop: 'aborted', lastTextChars: 0 } },
    };
    const g1b = deliveryCriteria(aborted).find((c) => c.id === 'G1B');
    expect(g1b!.pass).toBe(false);
  });

  it('PASSES the G1B criterion for the deterministic fallback report', () => {
    const fallback = {
      ...base,
      session: { ...base.session, deliveredReport: { source: 'fallback-coordinator-report' } },
    };
    const g1b = deliveryCriteria(fallback).find((c) => c.id === 'G1B');
    expect(g1b!.pass).toBe(true);
  });
});
