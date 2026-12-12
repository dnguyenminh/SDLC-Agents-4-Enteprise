/**
 * SA4E-445 VÒNG 6.1 (nhóm A) — an ABORTED worker MUST reach a real report.
 *
 * LIVE EVIDENCE (E2E run `preuat-qwen16k-r6`): 6/11 workers were cut
 * `aborted`; 2 of them died WITHOUT the forced report turn ⇒ their "report"
 * was the PRE-TOOL narration (119 or 692 chars) ⇒ the coordinator read a
 * scratchpad as a finding and the worker fell back to `[INCOMPLETE
 * SYNTHESIS]`.
 *
 * THE THREE RULES THIS SUITE PINS
 *   A1 — `visibleTextOf` (the peer branch): when the turn called a tool, the
 *        visible text is ONLY the text emitted AFTER the last tool call
 *        (`finalStepText`) — the pre-tool narration is NEVER the report.
 *   A2 — `needsSynthesis` (the worker work loop): an ABORTED worker always
 *        runs the synthesis turn (the forced report turn when it was cut).
 *   A3 — `shouldSkipIntermediateSynthesis`: an aborted worker with an EMPTY
 *        text skips the intermediate synthesis turn and goes STRAIGHT to the
 *        forced report turn (`lockAllTools` + the reasoning OFF).
 *
 * MUTATION PROOF: revert A1 / A2 / A3 ⇒ this suite FAILS
 * (`documents/SA4E-445/evidence/tier1/mutation-proof-preuat-vong61.mjs`).
 */
import { describe, it, expect, vi } from 'vitest';
import { visibleTextOf } from '../session-host/turn-visible-prompt.js';
import { runWorkerWorkLoop } from '../peer/worker-work-loop.js';
import type { PeerSessionTurnExecutor } from '../peer/types.js';
import type { WorkerFinalResult } from '../peer/worker-work-loop-types.js';

/** The report a healthy worker writes (the forced turn's answer). */
const REPORT = 'src/pi-workflow/peer/a.ts:12 — null deref on boot — root cause: missing guard\nFINDINGS: 1';

/** The pre-tool narration of the live workers (119 / 692 chars). */
function narration(chars: number): string {
  const base = 'Đang đọc mã nguồn để xác minh lỗi. ';
  return base.repeat(Math.ceil(chars / base.length)).slice(0, chars);
}

/** A peer collector double (the visible-text path reads the text channels). */
function peerCollector(text: string, finalStepText: string | undefined, stopReason: string) {
  return { chunks: [], toolCalls: [{ id: 0 }], text, finalStepText, thinking: '', stopReason };
}

/** ONE recorded turn of the host. */
interface RecordedTurn { prompt: string; opts?: Record<string, unknown> }

/** A host that RECORDS every turn (the prompt + the options of the turn). */
function recordingHost(replies: readonly WorkerFinalResult[]) {
  const calls: RecordedTurn[] = [];
  const promptTurn = vi.fn(async (text: string, opts?: Record<string, unknown>) => {
    calls.push({ prompt: text, opts });
    return replies[calls.length - 1] ?? { text: '', toolCalls: [], stopReason: 'stop' };
  });
  const host = { promptTurn, abort: vi.fn(async () => undefined) } as unknown as PeerSessionTurnExecutor;
  return { host, calls };
}

describe('SA4E-445 Vòng 6.1 (A1) — the peer visible text is the POST-TOOL text', () => {
  it('(a1) a 119-char pre-tool narration + an empty final step shows NOTHING', async () => {
    const out = await visibleTextOf(peerCollector(narration(119), '', 'aborted') as never, undefined, 'tab-a1', 'peer');
    expect(out).toBe('');
  });

  it('(a2) a 692-char pre-tool narration + an empty final step shows NOTHING', async () => {
    const out = await visibleTextOf(peerCollector(narration(692), '', 'aborted') as never, undefined, 'tab-a2', 'peer');
    expect(out).toBe('');
  });

  it('(a3) a collector WITHOUT finalStepText keeps the old behaviour', async () => {
    const out = await visibleTextOf(peerCollector(narration(119), undefined, 'stop') as never, undefined, 'tab-a3', 'peer');
    expect(out).toBe(narration(119));
  });

  it('(a4) a non-empty final step IS the report', async () => {
    const out = await visibleTextOf(peerCollector(narration(119), REPORT, 'stop') as never, undefined, 'tab-a4', 'peer');
    expect(out).toBe(REPORT);
  });
});

describe('SA4E-445 Vòng 6.1 (A2) — the aborted worker runs the report turn', () => {
  it('(b1) REPLAY: an aborted worker re-runs the report-only turn (no [INCOMPLETE SYNTHESIS])', async () => {
    const { host, calls } = recordingHost([
      { text: '', toolCalls: [], stopReason: 'length' },
      { text: REPORT, toolCalls: [], stopReason: 'stop' },
    ]);
    const first: WorkerFinalResult = { text: '119 ký tự lời dẫn', toolCalls: [{ id: 0 }], stopReason: 'aborted' };
    const result = await runWorkerWorkLoop(host, first, { turnOrigin: 'peer' });
    expect(calls.length).toBeGreaterThanOrEqual(2);
    expect(calls[0]?.opts?.synthesisMode).toBe(true);
    expect(calls[1]?.opts?.lockAllTools).toBe(true);
    expect(result.text).not.toContain('[INCOMPLETE SYNTHESIS');
  });

  it('(b2) the aborted worker ends with the REAL report (not the narration)', async () => {
    const { host } = recordingHost([
      { text: '', toolCalls: [], stopReason: 'length' },
      { text: REPORT, toolCalls: [], stopReason: 'stop' },
    ]);
    const first: WorkerFinalResult = { text: '119 ký tự lời dẫn', toolCalls: [{ id: 0 }], stopReason: 'aborted' };
    const result = await runWorkerWorkLoop(host, first, { turnOrigin: 'peer' });
    expect(result.text).toBe(REPORT);
  });

  it('(b3) the synthesis turn is what A2 unlocked (the worker did NOT stop silently)', async () => {
    const { host, calls } = recordingHost([{ text: REPORT, toolCalls: [], stopReason: 'stop' }]);
    const first: WorkerFinalResult = { text: '119 ký tự lời dẫn', toolCalls: [{ id: 0 }], stopReason: 'aborted' };
    await runWorkerWorkLoop(host, first, { turnOrigin: 'peer' });
    expect(calls.length).toBeGreaterThanOrEqual(1);
  });
});

describe('SA4E-445 Vòng 6.1 (A3) — an aborted + empty worker goes STRAIGHT to the forced turn', () => {
  it('(c1) the intermediate synthesis turn is SKIPPED (the forced turn is the first one)', async () => {
    const { host, calls } = recordingHost([{ text: REPORT, toolCalls: [], stopReason: 'stop' }]);
    const first: WorkerFinalResult = { text: '', toolCalls: [], stopReason: 'aborted' };
    await runWorkerWorkLoop(host, first, { turnOrigin: 'peer' });
    expect(calls).toHaveLength(1);
  });

  it('(c2) the forced turn locks the tools (the report-only turn)', async () => {
    const { host, calls } = recordingHost([{ text: REPORT, toolCalls: [], stopReason: 'stop' }]);
    const first: WorkerFinalResult = { text: '', toolCalls: [], stopReason: 'aborted' };
    await runWorkerWorkLoop(host, first, { turnOrigin: 'peer' });
    expect(calls[0]?.opts?.lockAllTools).toBe(true);
    expect(calls[0]?.opts?.synthesisMode).toBe(true);
  });

  it('(c3) the forced turn writes the report the worker never wrote', async () => {
    const { host } = recordingHost([{ text: REPORT, toolCalls: [], stopReason: 'stop' }]);
    const first: WorkerFinalResult = { text: '', toolCalls: [], stopReason: 'aborted' };
    const result = await runWorkerWorkLoop(host, first, { turnOrigin: 'peer' });
    expect(result.text).toBe(REPORT);
    expect(result.text).not.toContain('[INCOMPLETE SYNTHESIS');
  });
});
