/**
 * SA4E-445 VÒNG 6 — TRỤ CỘT 5 (P0-1 + P0-2) — the REPORT channel + the
 * coordinator's FIRST thinking cap.
 *
 * P0-1 — LIVE EVIDENCE (E2E run `preuat-qwen16k-r3`, coordinator `0a8fb22d`):
 * the turn wrote 113 chars BEFORE the first tool call, called
 * `worker_findings_recall` TWICE and produced NOTHING after the last call
 * (`stop=length`). The old `reportChannelText` returned those 113 pre-tool
 * chars ⇒ the host delivered the model's scratchpad as the user's report.
 * THE FIX: after a tool call the report is ONLY `finalStepText` — NEVER the
 * pre-tool narration. When it is empty the report is EMPTY ⇒
 * `isTruncatedOrEmptyDraft` is true ⇒ the deterministic fallback report runs.
 *
 * P0-2 — LIVE EVIDENCE (same run): the coordinator burned its monologue on
 * the FIRST thinking cap (the reasoning stayed ON) ⇒ it never reached the
 * report. THE FIX: `disableThinking: true` from the thinking-cap #1 of the
 * COORDINATOR. The tools are NOT locked and a WORKER is NOT affected.
 */
import { describe, it, expect } from 'vitest';
import { reportChannelText } from '../session-host/coordinator-report-channel.js';
import { isTruncatedOrEmptyDraft } from '../session-host/draft-truncation.js';
import { loopContinuationOpts } from '../pi-workflow-adapter/stream-loop-continuation.js';
import type { ThinkingContinuationCtx } from '../pi-workflow-adapter/thinking-budget-cap.js';
import type { TurnSignal } from '../pi-workflow-adapter/stream-loop-turn-callbacks.js';

/** The REAL 113-char pre-tool narration of the live replay `0a8fb22d`. */
const PRE_TOOL_TEXT =
  'Tôi sẽ dùng worker_findings_recall để lấy lại toàn bộ findings đã xác minh của các worker trước khi tổng hợp cuối';

/** The TWO `worker_findings_recall` calls of the live replay. */
const RECALL_CALLS = [
  { id: 'c1', name: 'worker_findings_recall', arguments: {} },
  { id: 'c2', name: 'worker_findings_recall', arguments: {} },
];

/** The signal of a thinking-cap trip (the cap #1 of the coordinator). */
const capSignal = (over: Partial<TurnSignal> = {}): TurnSignal => ({
  loopKind: 'thinking', loopReason: 'thinking_budget_exceeded', turnThinkingChars: 4001,
  sawToken: true, live: true, ...over,
});

describe('SA4E-445 Vòng 6 — Trụ cột 5 (P0-1): the report is the POST-tool text', () => {
  it('(a) after a tool call the report is `finalStepText` (NEVER the pre-tool text)', () => {
    const out = reportChannelText({
      text: PRE_TOOL_TEXT, thinking: '', stopReason: 'stop',
      toolCalls: RECALL_CALLS, finalStepText: 'BÁO CÁO cuối cùng.',
    });
    expect(out).toBe('BÁO CÁO cuối cùng.');
  });

  it('(b) the LIVE replay (0a8fb22d): 113 pre-tool chars + 2 recall calls + empty final step ⇒ EMPTY', () => {
    const collector = {
      text: PRE_TOOL_TEXT, thinking: 'the monologue', stopReason: 'length',
      toolCalls: RECALL_CALLS, finalStepText: '',
    };
    expect(PRE_TOOL_TEXT.length).toBe(113);
    expect(reportChannelText(collector)).toBe('');
    expect(isTruncatedOrEmptyDraft(reportChannelText(collector), collector.stopReason)).toBe(true);
  });

  it('(c) NO tool call ⇒ the OLD behaviour is unchanged (the whole text channel)', () => {
    expect(reportChannelText({ text: 'Báo cáo cuối.', thinking: 'x', stopReason: 'stop' })).toBe('Báo cáo cuối.');
    expect(reportChannelText({ text: '', thinking: 'the answer', stopReason: 'stop' })).toBe('');
    expect(reportChannelText({ text: '**', thinking: '', stopReason: 'length' })).toBe('**');
  });

  it('(c2) the optional args override the collector (the backward-compatible signature)', () => {
    expect(reportChannelText({ text: 'pre', stopReason: 'stop' }, 'post', [{ id: 'x' }])).toBe('post');
    expect(reportChannelText({ text: 'pre', stopReason: 'stop' }, '', [{ id: 'x' }])).toBe('');
  });
});

describe('SA4E-445 Vòng 6 — Trụ cột 5 (P0-2): the coordinator thinks OFF from the cap #1', () => {
  it('(d1) the coordinator\'s FIRST thinking cap turns the reasoning OFF', () => {
    const opts = loopContinuationOpts({ isCoordinator: true }, capSignal());
    expect(opts).toEqual({ disableThinking: true });
  });

  it('(d2) the tools are NOT locked (the coordinator keeps worker_findings_recall)', () => {
    const opts = loopContinuationOpts({ isCoordinator: true }, capSignal());
    expect(opts).not.toHaveProperty('lockAllTools');
    expect(opts).not.toHaveProperty('tools');
    expect(opts).not.toHaveProperty('synthesisMode');
  });

  it('(d3) a WORKER is NOT affected (the reasoning stays on)', () => {
    expect(loopContinuationOpts({ isCoordinator: false }, capSignal()).disableThinking).toBeUndefined();
  });

  it('(d4) a NON-thinking loop (repetition) of the coordinator keeps the OLD behaviour', () => {
    const signal = capSignal({ loopReason: 'repetition' });
    expect(loopContinuationOpts({ isCoordinator: true }, signal).disableThinking).toBeUndefined();
  });

  it('(d5) the last, non-abortable continuation still thinks OFF (the vòng 4 rule kept)', () => {
    const signal = capSignal({ loopReason: 'repetition', abortOnCap: false });
    expect(loopContinuationOpts({ isCoordinator: true }, signal).disableThinking).toBe(true);
  });
});
