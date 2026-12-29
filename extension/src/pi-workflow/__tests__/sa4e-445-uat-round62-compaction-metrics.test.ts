/**
 * SA4E-445 VÒNG 6.2 (BỔ SUNG) — THE COMPACTION COUNTERS ARE MEASURABLE ON DISK.
 *
 * THE GAP THE SM MEASURED: `compactionLlmCalls` + `totalCompactionMs` lived ONLY
 * in the worker-loop state — a RAM object that dies with the worker ⇒ the live
 * E2E could not measure the budget of the compaction. The number of ROLLING
 * FOLD passes was worse: `summarizeWithLlm` swallowed it entirely.
 *
 * THE RULES THIS SUITE PINS
 *   CM-1 — the artifact lands in `.pi/sessions/<id>/compaction-metrics.json`
 *           with the documented shape;
 *   CM-2 — two writes ADD the counters up; `trips` keeps the LATEST value;
 *   CM-3 — an empty `sessionId` / `workspaceRoot` NEVER throws and writes NOTHING;
 *   CM-4 — the counted digest reports the fold passes (0 = fast path, ≥1 = fold);
 *   CM-5 — REGRESSION: `summarizeWithLlm(llm, input)` (2 args) still returns the
 *           digest exactly as before (the new parameter is OPTIONAL);
 *   CM-6 — the PUBLISH path writes the artifact of the trip (the live evidence);
 *   CM-7 — a second trip ADDS its own counters (the artifact is the TOTAL, not
 *           the cumulative state written twice).
 *
 * MUTATION PROOF: revert the artifact ⇒ this suite FAILS
 * (`documents/SA4E-445/evidence/tier1/mutation-proof-preuat-vong62-hm1-hm2-compaction.mjs`).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { compactionMetricsPath, writeCompactionMetrics } from '../peer/worker-compaction-metrics.js';
import { buildCountedDigest } from '../peer/worker-compaction-digest.js';
import { summarizeWithLlm } from '../peer/worker-compaction-llm.js';
import { publishTripCompaction } from '../peer/worker-context-compaction.js';
import { initialState } from '../peer/worker-work-loop-state.js';
import { DIGEST_REPLY, recordingLlm, thinkingOf } from './sa4e-445-uat-round62-hm2-fixtures.js';

let WS = '';

/** The artifact of ONE session (the counters as they are on disk). */
function metricsFile(sessionId: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(compactionMetricsPath(sessionId, WS), 'utf8'));
}

/** The context of a worker that can compact (the session + the fail-open LLM). */
function workerCtx(sessionId: string, llm: ReturnType<typeof recordingLlm>['llm']) {
  return { sessionId, workspaceRoot: WS, task: 'review src', role: 'qa-agent', llm };
}

beforeAll(() => {
  WS = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-r62-metrics-'));
});
afterAll(() => {
  try { fs.rmSync(WS, { recursive: true, force: true }); } catch { /* best-effort */ }
});

describe('SA4E-445 Vòng 6.2 (bổ sung) — the compaction metrics artifact', () => {
  it('(CM-1) the metrics land in .pi/sessions/<id>/compaction-metrics.json', () => {
    const id = 'sess-r62-cm1';
    writeCompactionMetrics(id, WS, {
      trips: 1, compactionLlmCalls: 2, totalCompactionMs: 120, compactionFoldPasses: 1,
      compactionFoldFailed: 1,
    });
    const file = compactionMetricsPath(id, WS);
    expect(file).toContain(path.join('.code-intel', 'sessions', id));
    expect(fs.existsSync(file)).toBe(true);
    const data = metricsFile(id);
    expect(data.sessionId).toBe(id);
    expect(data.trips).toBe(1);
    expect(data.compactionLlmCalls).toBe(2);
    expect(data.totalCompactionMs).toBe(120);
    expect(data.compactionFoldPasses).toBe(1);
    expect(data.compactionFoldFailed).toBe(1);
    expect(typeof data.updatedAt).toBe('string');
  });

  it('(CM-2) two writes ADD the counters up and `trips` keeps the LATEST value', () => {
    const id = 'sess-r62-cm2';
    writeCompactionMetrics(id, WS, {
      trips: 1, compactionLlmCalls: 2, totalCompactionMs: 100, compactionFoldPasses: 1,
      compactionFoldFailed: 1,
    });
    writeCompactionMetrics(id, WS, {
      trips: 3, compactionLlmCalls: 5, totalCompactionMs: 250, compactionFoldPasses: 2,
      compactionFoldFailed: 0,
    });
    const data = metricsFile(id);
    expect(data.compactionLlmCalls).toBe(7);
    expect(data.totalCompactionMs).toBe(350);
    expect(data.compactionFoldPasses).toBe(3);
    expect(data.compactionFoldFailed).toBe(1);
    expect(data.trips).toBe(3);
  });

  it('(CM-3) an empty sessionId / workspaceRoot NEVER throws and writes NOTHING', () => {
    expect(() => writeCompactionMetrics('', WS, { trips: 1 })).not.toThrow();
    expect(() => writeCompactionMetrics('sess-r62-cm3', '', { trips: 1 })).not.toThrow();
    expect(fs.existsSync(compactionMetricsPath('', WS))).toBe(false);
    expect(fs.existsSync(compactionMetricsPath('sess-r62-cm3', ''))).toBe(false);
  });
});

describe('SA4E-445 Vòng 6.2 (bổ sung) — the fold passes reach the state', () => {
  it('(CM-4) the counted digest reports 0 fold passes on the fast path', async () => {
    const { llm } = recordingLlm(() => DIGEST_REPLY);
    const state: { compactionFoldPasses?: number; compactionLlmCalls?: number } = {};
    await buildCountedDigest(llm, { thinking: thinkingOf(500) }, state);
    expect(state.compactionFoldPasses).toBe(0);
    expect(state.compactionLlmCalls).toBe(1);
  });

  it('(CM-4b) the counted digest reports the fold passes of an over-cap thinking', async () => {
    const { llm } = recordingLlm((prompt) => (
      prompt.includes('folding the working memory') ? '- the folded conclusion' : DIGEST_REPLY
    ));
    const state: { compactionFoldPasses?: number } = {};
    await buildCountedDigest(llm, { thinking: thinkingOf(40_000), nCtx: 16384 }, state);
    expect(state.compactionFoldPasses).toBeGreaterThanOrEqual(1);
  });

  it('(CM-8) the FOLD FAILURE is counted (the heuristic carried the trip)', async () => {
    // SA4E-445 Vòng 6.2 (TA fix F9): the ratio guard REJECTS a reply that is
    // not smaller than the chunk ⇒ the trip carried the HEURISTIC digest ⇒ the
    // live run must be able to SEE it (the counter of the failed folds).
    const { llm } = recordingLlm((prompt) => (
      prompt.includes('folding the working memory') ? 'x'.repeat(40_000) : DIGEST_REPLY
    ));
    const state: { compactionFoldFailed?: number } = {};
    await buildCountedDigest(llm, { thinking: thinkingOf(40_000), nCtx: 16384 }, state);
    expect(state.compactionFoldFailed).toBe(1);
  });

  it('(CM-5) the 2-arg summarizeWithLlm still returns the digest (backward compatible)', async () => {
    const { llm } = recordingLlm(() => DIGEST_REPLY);
    const digest = await summarizeWithLlm(llm, { thinking: thinkingOf(500) });
    expect(digest?.source).toBe('llm');
    expect(digest?.decisions.length).toBeGreaterThan(0);
  });
});

describe('SA4E-445 Vòng 6.2 (bổ sung) — the publish path writes the artifact', () => {
  it('(CM-6) the PUBLISH path writes the artifact of the trip', async () => {
    const id = 'sess-r62-cm6';
    const { llm } = recordingLlm(() => DIGEST_REPLY);
    const state = initialState({ text: '', stopReason: 'aborted' }, thinkingOf(500));
    await publishTripCompaction(state, workerCtx(id, llm));
    const file = compactionMetricsPath(id, WS);
    expect(fs.existsSync(file)).toBe(true);
    const data = metricsFile(id);
    expect(data.trips).toBe(1);
    expect(data.compactionLlmCalls).toBe(1);
    expect(data.compactionFoldPasses).toBe(0);
    expect(typeof data.totalCompactionMs).toBe('number');
  });

  it('(CM-7) a second trip ADDS its own counters (the artifact is the TOTAL)', async () => {
    const id = 'sess-r62-cm7';
    const { llm } = recordingLlm(() => DIGEST_REPLY);
    const state = initialState({ text: '', stopReason: 'aborted' }, thinkingOf(500));
    await publishTripCompaction(state, workerCtx(id, llm));
    state.headroomTrips = 2;
    await publishTripCompaction(state, workerCtx(id, llm));
    const data = metricsFile(id);
    expect(data.trips).toBe(2);
    expect(data.compactionLlmCalls).toBe(2);
  });
});
