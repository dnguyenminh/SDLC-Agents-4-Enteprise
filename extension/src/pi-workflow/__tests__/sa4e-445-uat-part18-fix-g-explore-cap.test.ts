/**
 * SA4E-445 LANE G — JJ29 abortOnCap reader + JJ12 exploration thinking cap.
 * JJ29: the coordinator's LAST continuation honours abortOnCap=false (no hard-abort
 *   at 4,000 chars ⇒ textLen > 0, capped: true recorded); other trips still abort.
 * JJ12 AC#1/#2: lastThinking keeps the LONGEST analysis; resetTurn separates turns.
 * JJ12 AC#3: a small-tier exploration turn ruminating past 8,000 chars STOPS (live
 *   `23958c15` L10: 17,228 chars / 3m58s, stop = length); the analysis is kept.
 * JJ12 AC#3 + KK6: the cut worker goes STRAIGHT to the ONE report-only turn.
 * Every test drives the REAL modules — no re-implemented mechanism.
 *
 * The shared doubles live in `helpers/sa4e-445-uat-part18-fix-g-fixtures.ts`
 * (the file grew past the 200-line repo standard when the KK6 assertions landed).
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import * as fs from 'node:fs';
import { SMALL_TIER_MAX_THINKING_CHARS } from '../pi-workflow-adapter/thinking-budget-cap.js';
import { getAgentRuns, resetAgentRuns } from '../peer/agent-runs.js';
import { runTurnBody } from '../peer/dispatch-turn-execute.js';
import { runSynthesisTurn } from '../peer/worker-synthesis-turn.js';
import { createThinkingAccumulator, exploreThinkingSink } from '../peer/worker-thinking-fallback.js';
import { runWorkerWorkLoop } from '../peer/worker-work-loop.js';
import { runStreamLoopTurn } from '../pi-workflow-adapter/session-turn-stream-loop.js';
import {
  COORD_SESSION, TB, exploreHost, loopInput, loopState, ruminatingCoordinator, scriptedHost,
  signal, streamThinking, turnCallbacks, workerCtx,
} from './helpers/sa4e-445-uat-part18-fix-g-fixtures.js';

afterAll(() => { try { fs.rmSync(TB, { recursive: true, force: true }); } catch { /* temp cleanup */ } });

/**
 * SA4E-445 KK6 — the cut worker runs the ONE report-only turn (`lockAllTools`),
 * NOT the intermediate synthesis turn any more.
 */
function expectReportOnlyTurn(calls: unknown[][], index: number): void {
  expect(calls[index]?.[1]).toMatchObject({ synthesisMode: true, lockAllTools: true });
  expect(calls[index]?.[0] as string).toContain('STOP internal monologue NOW');
}

describe('SA4E-445 LANE G — JJ29 abortOnCap reader + JJ12 exploration thinking cap', () => {
  beforeEach(() => { resetAgentRuns(); });

  it('JJ29-1/2: abortOnCap=false suppresses the abort; the default still aborts', () => {
    const quiet = loopInput();
    const quietSig = signal({ abortOnCap: false });
    streamThinking(turnCallbacks(quiet, quietSig).onThinking, 'last-continuation', 55); // ≈5,300 > 4,000
    const loud = loopInput();
    const loudSig = signal();
    streamThinking(turnCallbacks(loud, loudSig).onThinking, 'default', 55);
    expect(quietSig.capped).toBe(true);
    expect(quietSig.live).toBe(true);
    expect(quiet.abortActiveSession).not.toHaveBeenCalled();
    expect(loudSig.loopReason).toBe('thinking_budget_exceeded');
    expect(loud.abortActiveSession).toHaveBeenCalledTimes(1);
  });

  it('JJ29-3: the coordinator LAST continuation exceeds 4,000 chars → NOT aborted → textLen > 0', async () => {
    getAgentRuns().open({
      runId: 'run-g', role: 'qa-agent', scope: 'src', title: 'qa-agent → src', round: 1,
      attempt: 1, state: 'running', startedAt: new Date().toISOString(), filesCovered: [], parentTabId: COORD_SESSION, tabId: 'child-g',
    });
    const aborts = vi.fn();
    const { promptTurn, thinkingChars } = ruminatingCoordinator();
    const outcome = await runStreamLoopTurn<{ text: string }>(
      loopInput({ promptTurn: promptTurn as never, abortActiveSession: aborts }),
    );
    expect(outcome.kind).toBe('done');
    if (outcome.kind !== 'done') return;
    expect(promptTurn).toHaveBeenCalledTimes(3);
    expect(aborts).toHaveBeenCalledTimes(2); // turns 1+2 only — the last one survives
    expect((outcome.res?.text ?? '').length).toBeGreaterThan(0);
    expect(thinkingChars[2] ?? 0).toBeGreaterThanOrEqual(SMALL_TIER_MAX_THINKING_CHARS); // still capped
  });

  it('JJ12 AC#3 + KK6: the exploration turn stops at the cap — the loop goes STRAIGHT to the report-only turn', async () => {
    const host = exploreHost(true, 'FINAL REPORT: FINDINGS: 0 — checked 3 files');
    const res = await runTurnBody(workerCtx(host));
    expect(host.abort).toHaveBeenCalledTimes(1); // the turn was STOPPED
    expect(host.promptTurn).toHaveBeenCalledTimes(2); // first turn → the ONE report-only turn
    expectReportOnlyTurn(host.promptTurn.mock.calls, 1); // SA4E-445 KK6: no intermediate synthesis
    expect(res.text).toContain('FINAL REPORT');
  });

  it('JJ12 AC#3: the aborted exploration turn still feeds the accumulator (analysis kept)', () => {
    const abort = vi.fn();
    const holder: { lastThinking?: string } = {};
    const sink = exploreThinkingSink(abort, createThinkingAccumulator(holder, undefined).onThinking, 16384);
    streamThinking(sink, 'explore', 100); // ≈8,745 chars > 8,000 → the turn is cut
    expect(abort).toHaveBeenCalledTimes(1);
    expect(holder.lastThinking ?? '').toContain('explore reasoning step 0'); // the analysis survives
    expect((holder.lastThinking ?? '').length).toBeGreaterThan(7000);
  });

  it('JJ12 AC#3 controls: under the cap nothing aborts; a normal peer turn is never aborted', async () => {
    const under = exploreHost(false, 'FINAL: a.ts:1 bug');
    const underRes = await runTurnBody(workerCtx(under));
    expect(under.abort).not.toHaveBeenCalled();
    expect(under.promptTurn).toHaveBeenCalledTimes(2); // first turn → continuation
    expect(underRes.text).toContain('FINAL:');
    const plain = scriptedHost((_n, _t, th) => { streamThinking(th, 'plain-peer', 100); return { text: 'peer answer', toolCalls: [] }; });
    const plainRes = await runTurnBody(workerCtx(plain, false));
    expect(plain.abort).not.toHaveBeenCalled();
    expect(plainRes.text).toBe('peer answer');
  });

  it('JJ12 AC#3 + KK6: a CONTINUATION exploration turn of a small-tier worker also stops at the cap', async () => {
    const host = exploreHost(true, 'FINAL REPORT: FINDINGS: 0');
    const res = await runWorkerWorkLoop(
      host, { text: '', toolCalls: [] }, { turnOrigin: 'peer' }, () => undefined, undefined, { nCtx: 16384 },
    );
    expect(host.abort).toHaveBeenCalledTimes(1);
    expect(host.promptTurn).toHaveBeenCalledTimes(2); // continuation → the ONE report-only turn
    expectReportOnlyTurn(host.promptTurn.mock.calls, 1); // SA4E-445 KK6: no intermediate synthesis
    expect(res.text).toContain('FINAL REPORT');
  });

  it('JJ12 AC#1: a capped/aborted synthesis turn never overwrites the 10,000-char analysis', async () => {
    const state = loopState({ lastThinking: `AC1 analysis ${'x'.repeat(9_980)} AC1-TAIL-MARKER` });
    const acc = createThinkingAccumulator(state, undefined);
    const host = scriptedHost((n, _t, onThinking) => {
      if (n === 1) { streamThinking(onThinking, 'SYNTHABORT', 30); return { text: '', toolCalls: [], stopReason: 'aborted' }; }
      return { text: '', toolCalls: [] }; // the forced turn writes nothing
    });
    await runSynthesisTurn(host, state, { turnOrigin: 'peer' }, undefined, acc.onThinking, undefined, acc.resetTurn);
    expect(state.lastThinking).toContain('AC1-TAIL-MARKER'); // the full analysis survived
    expect(state.lastThinking).not.toContain('SYNTHABORT'); // the truncated block did NOT win
    expect((state.lastThinking ?? '').length).toBeGreaterThanOrEqual(10_000);
  });

  it('JJ12 AC#2: resetTurn separates the synthesis and forced turns — no glued seam', async () => {
    const state = loopState();
    const acc = createThinkingAccumulator(state, undefined);
    const host = scriptedHost((n, _t, onThinking) => {
      if (n === 1) { streamThinking(onThinking, 'MARKERA', 20); return { text: '', toolCalls: [], stopReason: 'length' }; }
      streamThinking(onThinking, 'MARKERB', 5); // the forced turn's own thinking
      return { text: '', toolCalls: [] };
    });
    await runSynthesisTurn(host, state, { turnOrigin: 'peer' }, undefined, acc.onThinking, undefined, acc.resetTurn);
    expect(state.lastThinking).toContain('MARKERA'); // the synthesis turn's block is kept
    expect(state.lastThinking).not.toContain('MARKERB'); // the forced turn did NOT glue on
  });
});
