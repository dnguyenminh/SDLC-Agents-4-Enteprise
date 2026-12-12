/**
 * SA4E-445 Vòng 6.2 (HM4) — THE COMPACTION MUST BE MEASURABLE AND SERIALIZED.
 *
 * THE TWO DEFECTS IT FIXES (measured by the SM on the live run):
 *   - the METRICS had a BLIND SPOT: a digest the heuristic wrote looked
 *     EXACTLY like a digest the model wrote ⇒ nobody could tell that 6 of the
 *     10 workers carried a heuristic digest (the LLM contention);
 *   - the CONTENTION: two workers fired a 4–5K-token prompt at the local
 *     model AT THE SAME TIME (LM Studio serves `--parallel 4`) ⇒ the KV cache
 *     was thrashed ⇒ 6 of the 10 workers hit the 20.000 ms timeout.
 *
 * THE RULES THIS SUITE PINS
 *   HM4-1 — an LLM digest is counted as `digestLlmSucceeded` (1 per trip);
 *   HM4-2 — a FALLBACK digest is counted as `digestFallbackCount` (1 per trip);
 *   HM4-3 — the disk artifact carries BOTH counters and adds them up;
 *   HM4-4 — two concurrent compactions NEVER overlap (the FIFO queue);
 *   HM4-5 — the timeout of the digest grew to 35.000 ms (the queue + the
 *           generation must both fit);
 *   HM4-6 — a task that THROWS inside the queue never breaks the chain (the
 *           next compaction still runs).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildCountedDigest } from '../peer/worker-compaction-digest.js';
import { DIGEST_TIMEOUT_MS } from '../peer/worker-compaction-llm.js';
import { enqueueCompaction } from '../peer/worker-compaction-llm-queue.js';
import { compactionMetricsPath, writeCompactionMetrics } from '../peer/worker-compaction-metrics.js';
import { DIGEST_REPLY, recordingLlm, thinkingOf } from './sa4e-445-uat-round62-hm2-fixtures.js';

let WS = '';

/** The artifact of ONE session (the counters as they are on disk). */
function metricsFile(sessionId: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(compactionMetricsPath(sessionId, WS), 'utf8'));
}

beforeAll(() => {
  WS = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-r621-hm4-'));
});
afterAll(() => {
  try { fs.rmSync(WS, { recursive: true, force: true }); } catch { /* best-effort */ }
});

describe('SA4E-445 vòng 6.2 HM4 — the digest source is MEASURABLE', () => {
  it('(HM4-1) an LLM digest is counted as `digestLlmSucceeded`', async () => {
    const { llm } = recordingLlm(() => DIGEST_REPLY);
    const state: { digestLlmSucceeded?: number; digestFallbackCount?: number } = {};
    await buildCountedDigest(llm, { thinking: thinkingOf(500) }, state);
    expect(state.digestLlmSucceeded).toBe(1);
    expect(state.digestFallbackCount).toBe(0);
  });

  it('(HM4-2) a FALLBACK digest is counted as `digestFallbackCount`', async () => {
    const { llm } = recordingLlm(() => { throw new Error('llm down'); });
    const state: { digestLlmSucceeded?: number; digestFallbackCount?: number } = {};
    await buildCountedDigest(llm, { thinking: thinkingOf(500) }, state);
    expect(state.digestLlmSucceeded).toBe(0);
    expect(state.digestFallbackCount).toBe(1);
  });

  it('(HM4-2b) NO LLM at all is a fallback too (the heuristic carries the trip)', async () => {
    const state: { digestLlmSucceeded?: number; digestFallbackCount?: number } = {};
    await buildCountedDigest(undefined, { thinking: thinkingOf(500) }, state);
    expect(state.digestLlmSucceeded).toBe(0);
    expect(state.digestFallbackCount).toBe(1);
  });

  it('(HM4-3) the artifact carries BOTH counters and adds them up', () => {
    const id = 'sess-r621-hm4';
    writeCompactionMetrics(id, WS, { digestLlmSucceeded: 1, digestFallbackCount: 0 });
    writeCompactionMetrics(id, WS, { digestLlmSucceeded: 2, digestFallbackCount: 1 });
    const data = metricsFile(id);
    expect(data.digestLlmSucceeded).toBe(3);
    expect(data.digestFallbackCount).toBe(1);
  });

  it('(HM4-3b) an OLD artifact (without the fields) defaults to 0', () => {
    const id = 'sess-r621-hm4-old';
    const file = compactionMetricsPath(id, WS);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ sessionId: id, trips: 1 }), 'utf8');
    writeCompactionMetrics(id, WS, { digestLlmSucceeded: 1 });
    const data = metricsFile(id);
    expect(data.digestLlmSucceeded).toBe(1);
    expect(data.digestFallbackCount).toBe(0);
  });
});

describe('SA4E-445 vòng 6.2 HM4 — the compactions are SERIALIZED', () => {
  it('(HM4-4) two concurrent compactions NEVER overlap', async () => {
    let active = 0;
    let maxActive = 0;
    const llm = {
      chat: async (): Promise<string> => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((r) => setTimeout(r, 20));
        active -= 1;
        return DIGEST_REPLY;
      },
    };
    const a: { digestLlmSucceeded?: number } = {};
    const b: { digestLlmSucceeded?: number } = {};
    await Promise.all([
      buildCountedDigest(llm, { thinking: thinkingOf(500) }, a),
      buildCountedDigest(llm, { thinking: thinkingOf(500) }, b),
    ]);
    expect(maxActive).toBe(1);
    expect(a.digestLlmSucceeded).toBe(1);
    expect(b.digestLlmSucceeded).toBe(1);
  });

  it('(HM4-6) a task that THROWS inside the queue never breaks the chain', async () => {
    await expect(enqueueCompaction(async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    const after = await enqueueCompaction(async () => 'still alive');
    expect(after).toBe('still alive');
  });

  it('(HM4-5) the timeout of the digest covers the queue + the generation', () => {
    // SA4E-445 Vòng 6.2.2 (HM6 — budget fix): 35.000 → 45.000 → 60.000 ms.
    // The isolated measurement of the SAME server/model gave a p100 of
    // 47,8 s ⇒ 45 s was NOT enough. 60.000 ms is the budget of the
    // GENERATION (NOT a relaxation of a quality gate — these two constants
    // are NOT gate criteria): the signal is still created INSIDE
    // `digestCall`, so the timeout still bills only the GENERATION — the
    // FIFO waiting time is NOT counted.
    expect(DIGEST_TIMEOUT_MS).toBe(60_000);
  });
});
