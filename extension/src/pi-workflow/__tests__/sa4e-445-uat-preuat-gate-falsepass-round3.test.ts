/**
 * SA4E-445 — the Pre-UAT Gate: round 3 of the FALSE-PASS hunt (run `preuat-qwen16k`).
 *
 * LIVE EVIDENCE (the REAL artifacts of the E2E run `preuat-qwen16k`, 2026-12-06,
 * model `qwen-text` — NOT a theory):
 *   1. the coordinator transcript `2026-12-06T02-16-03-161Z_…jsonl` ends with
 *      `stop=length`, **0 visible text** and 8.811 REASONING chars;
 *   2. `.code-intel/sessions/019ddc0f-…/delivered-report.json` says
 *      `source: "coordinator-report"` and carries the internal monologue
 *      ("Let me understand the situation. I'm a Scrum Master coordinator…");
 *   3. the artifact was written by an EARLIER aborted turn ⇒ it was STALE ⇒
 *      the scorecard measured `G1=0`, `I3=VIOLATED`, `hardViolations=1` and the
 *      gate said CODE FAIL (`G1B` caught the truncation).
 *
 * THE FIX THIS SUITE PINS
 *   P0-C — the REPORT is the TEXT channel: a turn that produced NO visible
 *          text (dead stop OR reasoning-only) has NO report ⇒ the
 *          deterministic fallback report answers, NEVER the reasoning
 *          monologue (any stop reason).
 *
 * (The cut-off recovery + the gate criteria are pinned by
 * `…-falsepass-round3-gate.test.ts`.)
 *
 * MUTATION PROOF: revert the rule ⇒ the matching test FAILS.
 */
import { describe, expect, it } from 'vitest';
import { visibleTextOf } from '../session-host/turn-visible-prompt.js';
import { reportChannelText } from '../session-host/coordinator-report-channel.js';
import { readDeliveredReport } from '../session-host/delivered-report-store.js';
import {
  reasoningOnly, workspaceWithFindings, workspaceWithoutFindings,
} from './helpers/sa4e-445-uat-fp3-fixtures.js';

describe('SA4E-445 — round 3: the REPORT is the TEXT channel, never the reasoning', () => {
  it('a DEAD turn has NO report (the monologue is not the answer)', () => {
    expect(reportChannelText(reasoningOnly('length') as never)).toBe('');
    expect(reportChannelText(reasoningOnly('aborted') as never)).toBe('');
    expect(reportChannelText(reasoningOnly('error') as never)).toBe('');
  });

  it('a NORMAL turn with ONLY reasoning has NO report either (never the answer)', () => {
    const out = reportChannelText({ text: '', thinking: 'the answer', stopReason: 'stop' } as never);
    expect(out).toBe('');
  });

  it('a turn with visible text keeps the visible text', () => {
    const out = reportChannelText({ text: 'Báo cáo cuối.', thinking: 'x', stopReason: 'stop' } as never);
    expect(out).toBe('Báo cáo cuối.');
  });

  it('delivers the DETERMINISTIC report (not the monologue) when the turn died with no text', async () => {
    const tabId = 'tab-reasoning-only';
    const root = workspaceWithFindings(tabId);
    const out = await visibleTextOf(reasoningOnly('length') as never, root, tabId);
    expect(out).not.toContain('Let me understand the situation');
    expect(out.trim().length).toBeGreaterThan(40);
  });

  it('persists the FALLBACK source (never the monologue as coordinator-report)', async () => {
    const tabId = 'tab-reasoning-only-2';
    const root = workspaceWithFindings(tabId);
    await visibleTextOf(reasoningOnly('aborted') as never, root, tabId);
    const report = readDeliveredReport(root, tabId);
    expect(report?.source).toBe('fallback-coordinator-report');
    expect(report?.report ?? '').not.toContain('Let me understand the situation');
  });

  it('delivers the DETERMINISTIC report for a NORMAL turn with only reasoning', async () => {
    const tabId = 'tab-reasoning-only-normal';
    const root = workspaceWithFindings(tabId);
    const out = await visibleTextOf(reasoningOnly('stop') as never, root, tabId);
    expect(out).not.toContain('Let me understand the situation');
    expect(readDeliveredReport(root, tabId)?.source).toBe('fallback-coordinator-report');
  });

  it('delivers NOTHING when there is no report to deliver (the monologue is NEVER the answer)', async () => {
    const tabId = 'tab-reasoning-only-3';
    const root = workspaceWithoutFindings(tabId);
    const out = await visibleTextOf(reasoningOnly('length') as never, root, tabId);
    expect(out).toBe('');
    expect(readDeliveredReport(root, tabId)).toBeNull();
  });

  it('never persists the monologue as coordinator-report (any stop reason)', async () => {
    for (const stop of ['length', 'aborted', 'error', 'stop']) {
      const tabId = `tab-monologue-${stop}`;
      const root = workspaceWithFindings(tabId);
      await visibleTextOf(reasoningOnly(stop) as never, root, tabId);
      const report = readDeliveredReport(root, tabId);
      expect(report?.source).not.toBe('coordinator-report');
      expect(report?.report ?? '').not.toContain('Let me understand the situation');
    }
  });
});
