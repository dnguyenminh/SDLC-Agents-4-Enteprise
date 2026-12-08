/**
 * SA4E-445 VÒNG 6.2 (HM1) — THE COMPACTION + THE DIGEST COME BEFORE THE FORCED TURN.
 *
 * THE P0 (measured by the SM on the live run `2a47cfaf`): the compaction block
 * + the digest were published ONLY for a `TOKEN_HEADROOM_REACHED` trip, and
 * the publish happened INSIDE the continuation loop (`worker-work-loop-run.ts`)
 * — a trip in the FIRST turn never reached it (the loop does not run for a
 * hard stop) ⇒ **0 of 13 transcripts** carried a digest marker. The reasoning
 * that the eviction destroys was lost with nothing to carry it forward.
 *
 * THE RULES THIS SUITE PINS
 *   HM1-1 — the FORCED turn's prompt carries the compaction digest;
 *   HM1-2 — the `context-compaction` event is published BEFORE the turn runs;
 *   HM1-3 — the event carries the canonical reason of the trip
 *           (`THINKING_BUDGET_COMPACT` for a cut turn, the historical
 *           `TOKEN_HEADROOM_REACHED` for the context brake);
 *   HM1-4 — a cut turn advances the TRIP counter ⇒ the cached digest of the
 *           previous trip is NEVER re-injected;
 *   HM1-5 — a cut turn WITHOUT thinking does NOT compact (no digest, no event).
 *
 * MUTATION PROOF: revert HM1 ⇒ this suite FAILS
 * (`documents/SA4E-445/evidence/tier1/mutation-proof-preuat-vong62-hm1-hm2-compaction.mjs`).
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { runWorkerWorkLoop } from '../peer/worker-work-loop.js';
import { cacheDigest, cachedDigest } from '../peer/worker-compaction-digest.js';
import { initialState } from '../peer/worker-work-loop-state.js';
import { noteHeadroomTrip } from '../peer/worker-compaction-trip.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import type { PeerSessionTurnExecutor } from '../peer/types.js';
import type { WorkerFinalResult } from '../peer/worker-work-loop-types.js';

/** The thinking of a worker that was cut (the reasoning the eviction destroys). */
const THINKING = 'The wait helper never times out on a missing element, so the retry loop spins forever. '.repeat(8);

/** The report the forced turn writes. */
const REPORT = 'src/a.ts:12 — null deref on boot — root cause: missing guard\nFINDINGS: 1';

let WS = '';

/** ONE recorded step of the worker (an event or a model turn). */
interface Step { kind: 'event' | 'turn'; name: string; prompt?: string; reason?: string }

/** A host that RECORDS the order of the events and the turns. */
function recordingHost(steps: Step[], replies: readonly WorkerFinalResult[]): PeerSessionTurnExecutor {
  let turn = 0;
  const promptTurn = vi.fn(async (text: string) => {
    steps.push({ kind: 'turn', name: 'promptTurn', prompt: text });
    const reply = replies[turn] ?? { text: '', toolCalls: [], stopReason: 'stop' };
    turn += 1;
    return reply;
  });
  return { promptTurn, abort: vi.fn(async () => undefined) } as unknown as PeerSessionTurnExecutor;
}

/** The event recorder (the order of the events matters). */
function eventRecorder(steps: Step[]): (e: ToolLiveEvent) => void {
  return (e) => {
    const reason = (e.args as { reason?: string } | undefined)?.reason;
    steps.push({ kind: 'event', name: e.name, reason });
  };
}

/** Run ONE worker that was cut in its first turn (the live P0 scenario). */
async function runCutWorker(steps: Step[], sessionId: string, thinking?: string): Promise<void> {
  const host = recordingHost(steps, [{ text: REPORT, toolCalls: [], stopReason: 'stop' }]);
  const first: WorkerFinalResult = { text: '', toolCalls: [], stopReason: 'aborted' };
  await runWorkerWorkLoop(host, first, { turnOrigin: 'peer' }, eventRecorder(steps), undefined, {
    sessionId, workspaceRoot: WS, task: 'review src', role: 'qa-agent', initialThinking: thinking,
  });
}

beforeAll(() => {
  WS = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-r62-hm1-'));
});
afterAll(() => {
  try { fs.rmSync(WS, { recursive: true, force: true }); } catch { /* best-effort */ }
});

describe('SA4E-445 Vòng 6.2 (HM1) — the forced turn carries the digest', () => {
  it('(HM1-1) the FORCED turn\'s prompt carries the compaction block (the digest)', async () => {
    const steps: Step[] = [];
    await runCutWorker(steps, 'sess-hm1-1', THINKING);
    const turn = steps.find((s) => s.kind === 'turn');
    expect(turn?.prompt).toContain('Compaction·');
  });

  it('(HM1-2) the context-compaction event is published BEFORE the forced turn', async () => {
    const steps: Step[] = [];
    await runCutWorker(steps, 'sess-hm1-2', THINKING);
    const compaction = steps.findIndex((s) => s.kind === 'event' && s.name === 'context-compaction');
    const turn = steps.findIndex((s) => s.kind === 'turn');
    expect(compaction).toBeGreaterThanOrEqual(0);
    expect(compaction).toBeLessThan(turn);
  });

  it('(HM1-3) the event carries the canonical reason of a cut turn', async () => {
    const steps: Step[] = [];
    await runCutWorker(steps, 'sess-hm1-3', THINKING);
    const start = steps.find((s) => s.kind === 'event' && s.name === 'context-compaction');
    expect(start?.reason).toBe('THINKING_BUDGET_COMPACT');
  });

  it('(HM1-3b) the context brake keeps its historical reason', async () => {
    const steps: Step[] = [];
    const host = recordingHost(steps, [{ text: REPORT, toolCalls: [], stopReason: 'stop' }]);
    const first: WorkerFinalResult = {
      text: '', toolCalls: [], stopReason: 'batch-budget-reached', tripReason: 'TOKEN_HEADROOM_REACHED',
    };
    await runWorkerWorkLoop(host, first, { turnOrigin: 'peer' }, eventRecorder(steps), undefined, {
      sessionId: 'sess-hm1-3b', workspaceRoot: WS, task: 'review src', role: 'qa-agent', initialThinking: THINKING,
    });
    const start = steps.find((s) => s.kind === 'event' && s.name === 'context-compaction');
    expect(start?.reason).toBe('TOKEN_HEADROOM_REACHED');
  });
});

describe('SA4E-445 Vòng 6.2 (HM1) — the trip counter advances on a cut turn', () => {
  it('(HM1-4) a cut turn advances the trip counter (the cached digest is NOT reused)', () => {
    const state = initialState({ text: '', stopReason: 'aborted' }, THINKING);
    cacheDigest(state, 1, { decisions: ['the old digest'], context: [], source: 'llm' });
    expect(cachedDigest(state, state.headroomTrips ?? 0)).toBeDefined();

    noteHeadroomTrip(state, { text: '', stopReason: 'aborted' });

    expect(state.headroomTrips).toBe(2);
    expect(cachedDigest(state, state.headroomTrips ?? 0)).toBeUndefined();
  });

  it('(HM1-4b) a cut turn WITHOUT thinking is NOT a trip', () => {
    const state = initialState({ text: '', stopReason: 'aborted' });
    expect(noteHeadroomTrip(state, { text: '', stopReason: 'aborted' })).toBe(false);
    expect(state.headroomTrips).toBe(0);
  });
});

describe('SA4E-445 Vòng 6.2 (HM1) — a cut turn without thinking does NOT compact', () => {
  it('(HM1-5) no compaction event and no digest in the forced prompt', async () => {
    const steps: Step[] = [];
    await runCutWorker(steps, 'sess-hm1-5');
    expect(steps.filter((s) => s.kind === 'event' && s.name === 'context-compaction')).toHaveLength(0);
    const turn = steps.find((s) => s.kind === 'turn');
    expect(turn?.prompt).not.toContain('Compaction·');
  });
});
