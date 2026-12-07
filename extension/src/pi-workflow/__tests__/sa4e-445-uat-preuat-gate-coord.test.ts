/**
 * SA4E-445 — the Pre-UAT Gate: the SHARED coordinator resolver.
 *
 * WHY this suite exists: `.pi/sessions/` holds the transcripts of EVERY past
 * run. The coordinator used to be picked by "the latest [AUTO-DELEGATION]
 * candidate" ⇒ judging an OLD run after a NEWER run existed measured the
 * WRONG transcript. The real proof: session `9b9af7b5` was judged with the
 * coordinator of E2E run #4 — a coordinator WITHOUT the 12 recall failures ⇒
 * the gate printed "0 recall failures" (a FALSE PASS).
 *
 * The fix is ONE resolver shared by the scorecard AND the gate
 * (`scripts/scorecard/coordinator.mjs`), plus the gate PINS the transcript it
 * judged (`--coord-file`) and the new COORD criterion alarms on any
 * divergence.
 *
 * MUTATION PROOF: revert the "spawned the workers" rule / the run-window rule
 * / the COORD criterion / the pinning ⇒ the matching test FAILS.
 */
import { describe, expect, it } from 'vitest';
import { coordCriterion, hardGate } from '../../../../scripts/uat/live-e2e-gate-criteria.mjs';
import { scorecardArgs } from '../../../../scripts/uat/live-e2e-gate.mjs';
import { pickByFile, pickCoordinator, startedAt } from '../../../../scripts/scorecard/coordinator.mjs';

/** ONE transcript (the shape the gate reads). */
function transcript(file: string, msgs: Array<Record<string, unknown>>): Record<string, unknown> {
  return { file, msgs, assistants: msgs.filter((m) => m.role === 'assistant'), last: msgs[msgs.length - 1], raw: '' };
}

/** A coordinator candidate (the plan marker in the FIRST user message). */
function candidate(file: string, at: string): Record<string, unknown> {
  return transcript(file, [
    { role: 'user', timestamp: at, content: [{ type: 'text', text: 'review 2 scope\n\n[AUTO-DELEGATION] Plan' }] },
    { role: 'assistant', timestamp: at, content: [{ type: 'text', text: 'the plan' }] },
  ]);
}

/** A worker transcript of the tab `coord-1` (the exact needle). */
function worker(file: string, at: string): Record<string, unknown> {
  const t = transcript(file, [
    { role: 'user', timestamp: at, content: [{ type: 'text', text: '--- [DELEGATED TASK from your coordinator\nfrom coordinator tab: coord-1' }] },
  ]);
  t.raw = 'from coordinator tab: coord-1';
  return t;
}

describe('SA4E-445 — Pre-UAT Gate: the SHARED coordinator resolver', () => {
  it('picks the candidate that SPAWNED the workers — NOT the latest run', () => {
    const mine = candidate('mine.jsonl', '2026-12-05T20:59:00.000Z');
    const other = candidate('other.jsonl', '2026-12-05T21:59:00.000Z');
    const w = worker('worker.jsonl', '2026-12-05T20:59:20.000Z');
    const pick = pickCoordinator([other, w, mine], 'coord-1');
    expect(pick.transcript).toBe(mine);
    expect(pick.matchedBy).toBe('auto-delegation-before-workers');
  });

  it('prefers the candidate INSIDE the run window', () => {
    const mine = candidate('mine.jsonl', '2026-12-05T21:03:40.000Z');
    const other = candidate('other.jsonl', '2026-12-05T22:10:00.000Z');
    const win = { start: Date.parse('2026-12-05T21:03:30.000Z'), end: Date.parse('2026-12-05T21:04:46.000Z') };
    const pick = pickCoordinator([other, mine], 'coord-1', { window: win });
    expect(pick.transcript).toBe(mine);
    expect(pick.matchedBy).toBe('auto-delegation-in-run-window');
  });

  it('pins the coordinator by FILE NAME (the gate ghim transcript nó kiểm)', () => {
    const mine = candidate('mine.jsonl', '2026-12-05T20:59:00.000Z');
    const pick = pickByFile([mine], 'mine.jsonl');
    expect(pick.transcript).toBe(mine);
    expect(pick.matchedBy).toBe('pinned-file');
  });

  it('FAILS LOUD when the pinned coordinator transcript does not exist', () => {
    const pick = pickByFile([candidate('mine.jsonl', '2026-12-05T20:59:00.000Z')], 'gone.jsonl');
    expect(pick.transcript).toBeNull();
    expect(pick.reason).toMatch(/gone\.jsonl/);
  });

  it('the COORD criterion FAILS when the scorecard measured another transcript', () => {
    const scope = { coord: { file: '/x/mine.jsonl' } };
    expect(coordCriterion({ session: { coordinatorJsonl: 'mine.jsonl' } }, scope).pass).toBe(true);
    expect(coordCriterion({ session: { coordinatorJsonl: 'other.jsonl' } }, scope).pass).toBe(false);
    expect(coordCriterion({ session: {} }, scope).pass).toBe(false);
  });

  it('the HARD GATE really contains the COORD criterion', () => {
    const scope = { coord: { file: '/x/mine.jsonl' }, all: [] };
    const hard = hardGate({ session: { coordinatorJsonl: 'mine.jsonl' } }, [], scope, '');
    expect(hard.criteria.map((c) => c.id)).toContain('COORD');
  });

  it('the gate PINS the judged transcript into the scorecard call', () => {
    const argv = scorecardArgs({ coordTabId: 'tab-1', prev: null, tag: 't' }, 'out.json', 'mine.jsonl');
    const i = argv.indexOf('--coord-file');
    expect(i).toBeGreaterThan(-1);
    expect(argv[i + 1]).toBe('mine.jsonl');
  });

  it('reads the transcript START from the FILE NAME, not from the first message', () => {
    // The real shape of a coordinator: the user prompt (the plan) has NO
    // timestamp ⇒ the first TIMESTAMPED message is the FINAL answer, i.e.
    // AFTER the workers already ran (measured on live run #4: 22:00:10 vs the
    // real start 21:59:03 — and the first worker started at 21:59:26).
    const t = transcript('2026-12-05T21-59-03-608Z_01a24837-abc.jsonl', [
      { role: 'user', content: [{ type: 'text', text: 'review 2 scope\n\n[AUTO-DELEGATION] Plan' }] },
      { role: 'assistant', timestamp: '2026-12-05T22:00:10.631Z', content: [{ type: 'text', text: 'done' }] },
    ]);
    expect(startedAt(t)).toBe(Date.parse('2026-12-05T21:59:03.608Z'));
  });

  it('falls back to the first message when the FILE NAME carries no timestamp', () => {
    const t = transcript('mine.jsonl', [
      { role: 'user', timestamp: '2026-12-05T20:59:00.000Z', content: [{ type: 'text', text: 'x' }] },
    ]);
    expect(startedAt(t)).toBe(Date.parse('2026-12-05T20:59:00.000Z'));
  });

  it('picks the coordinator whose tab was created right before its workers', () => {
    // The coordinator tab was created at 21:59:03 but its first TIMESTAMPED
    // message is at 22:00:10 (after the workers) ⇒ a resolver that uses the
    // message timestamps picks the PREVIOUS run's coordinator.
    const mine = transcript('2026-12-05T21-59-03-608Z_mine.jsonl', [
      { role: 'user', content: [{ type: 'text', text: 'review 2 scope\n\n[AUTO-DELEGATION] Plan' }] },
      { role: 'assistant', timestamp: '2026-12-05T22:00:10.631Z', content: [{ type: 'text', text: 'done' }] },
    ]);
    const older = candidate('2026-12-05T21-03-34-110Z_older.jsonl', '2026-12-05T21:03:40.000Z');
    const w = worker('2026-12-05T21-59-26-569Z_worker.jsonl', '2026-12-05T21:59:26.689Z');
    const pick = pickCoordinator([older, w, mine], 'coord-1');
    expect(pick.transcript).toBe(mine);
    expect(pick.matchedBy).toBe('auto-delegation-before-workers');
  });
});
